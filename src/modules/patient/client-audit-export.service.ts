import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';

import { Roles } from '@common/constants';
import type { AuthTokenPayload } from '@common/types';
import {
  buildZipBuffer,
  mergeCsvSections,
  parseCsv,
  rowsToCsv,
  type ZipEntry,
} from '@common/utils/zip-archive.util';
import {
  ChatThreadTag,
  ChatThreadTagKind,
} from '@modules/chat/entities/chat-thread-tag.entity';
import { ChatMessage } from '@modules/chat/entities/chat-message.entity';
import { ChatThread } from '@modules/chat/entities/chat-thread.entity';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { FilesService } from '@modules/files/files.service';
import {
  FamilyShiftFreeformNote,
  FamilyShiftFreeformNoteScope,
} from '@modules/family-portal/entities/family-shift-freeform-note.entity';
import { ShiftCarePlanItem } from '@modules/shift-care-plan/entities/shift-care-plan-item.entity';
import { Visit } from '@modules/visit/entities/visit.entity';

import {
  BulkClientAuditExportDto,
  ClientAuditExportDto,
} from './dto/client-audit-export.dto';
import { ClientRelationsCall } from './entities/client-relations-call.entity';
import { Patient } from './entities/patient.entity';

const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB per file
const MAX_TOTAL_FILE_BYTES = 100 * 1024 * 1024; // 100 MB total binaries
const MAX_BULK_CLIENTS = 25;

export type ClientAuditExportResult = {
  buffer: Buffer;
  filename: string;
  contentType: string;
};

type ClientAuditBundle = {
  clientLabel: string;
  clientName: string;
  entries: ZipEntry[];
  includedSections: string[];
  hasBinaryFiles: boolean;
};

@Injectable()
export class ClientAuditExportService {
  constructor(
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(Visit)
    private readonly visitRepository: Repository<Visit>,
    @InjectRepository(ClientRelationsCall)
    private readonly relationsCallRepository: Repository<ClientRelationsCall>,
    @InjectRepository(FileRecord)
    private readonly fileRepository: Repository<FileRecord>,
    @InjectRepository(ChatThreadTag)
    private readonly chatThreadTagRepository: Repository<ChatThreadTag>,
    @InjectRepository(ChatMessage)
    private readonly chatMessageRepository: Repository<ChatMessage>,
    @InjectRepository(ChatThread)
    private readonly chatThreadRepository: Repository<ChatThread>,
    @InjectRepository(ShiftCarePlanItem)
    private readonly shiftCarePlanItemRepository: Repository<ShiftCarePlanItem>,
    @InjectRepository(FamilyShiftFreeformNote)
    private readonly familyFreeformNoteRepository: Repository<FamilyShiftFreeformNote>,
    private readonly filesService: FilesService,
  ) {}

  async exportAuditPackage(
    patientId: string,
    orgId: string,
    dto: ClientAuditExportDto,
    actor: AuthTokenPayload,
  ): Promise<ClientAuditExportResult> {
    this.assertAdminOrSuperAdmin(actor);
    this.assertAtLeastOneCategory(dto);

    const bundle = await this.buildClientAuditBundle(
      patientId,
      orgId,
      dto,
      actor,
    );
    const auditBaseName = `${bundle.clientLabel}_audit`;

    const csvEntries = bundle.entries.filter((entry) =>
      entry.path.endsWith('.csv'),
    );
    const wantsCsvOnly = dto.format === 'csv' && !bundle.hasBinaryFiles;

    if (wantsCsvOnly && csvEntries.length === 1) {
      const only = csvEntries[0];
      const csvText =
        typeof only.data === 'string' ? only.data : only.data.toString('utf8');
      return {
        buffer: Buffer.from(csvText, 'utf8'),
        filename: `${auditBaseName}.csv`,
        contentType: 'text/csv; charset=utf-8',
      };
    }

    if (wantsCsvOnly && csvEntries.length > 1) {
      const categoryFromPath = (path: string) => {
        if (path.includes('_chats.csv')) return 'Chats';
        if (path.includes('_notes.csv')) return 'Notes';
        if (path.includes('_shifts.csv')) return 'Shifts';
        return 'Data';
      };
      const combined = mergeCsvSections(
        csvEntries.map((entry) => ({
          category: categoryFromPath(entry.path),
          csv:
            typeof entry.data === 'string'
              ? entry.data
              : entry.data.toString('utf8'),
        })),
      );
      return {
        buffer: Buffer.from(combined, 'utf8'),
        filename: `${auditBaseName}.csv`,
        contentType: 'text/csv; charset=utf-8',
      };
    }

    const zip = buildZipBuffer(bundle.entries);
    return {
      buffer: zip,
      filename: `${auditBaseName}.zip`,
      contentType: 'application/zip',
    };
  }

  /**
   * Multi-client audit: one master ZIP with a folder per client plus a
   * top-level README. Always ZIP (files and multi-client layout require it).
   */
  async exportBulkAuditPackage(
    orgId: string,
    dto: BulkClientAuditExportDto,
    actor: AuthTokenPayload,
  ): Promise<ClientAuditExportResult> {
    this.assertAdminOrSuperAdmin(actor);
    this.assertAtLeastOneCategory(dto);

    const clientIds = [...new Set(dto.clientIds ?? [])];
    if (clientIds.length === 0) {
      throw new BadRequestException('Select at least one client.');
    }
    if (clientIds.length > MAX_BULK_CLIENTS) {
      throw new BadRequestException(
        `You can export at most ${MAX_BULK_CLIENTS} clients at once.`,
      );
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const masterEntries: ZipEntry[] = [];
    const clientSummaries: string[] = [];
    const usedFolders = new Set<string>();

    for (const clientId of clientIds) {
      const bundle = await this.buildClientAuditBundle(
        clientId,
        orgId,
        dto,
        actor,
      );
      let folder = bundle.clientLabel;
      if (usedFolders.has(folder.toLowerCase())) {
        folder = this.safeFileToken(
          `${bundle.clientLabel}_${clientId.slice(0, 8)}`,
        );
      }
      usedFolders.add(folder.toLowerCase());

      for (const entry of bundle.entries) {
        masterEntries.push({
          path: `${folder}/${entry.path}`,
          data: entry.data,
        });
      }
      clientSummaries.push(
        `- ${bundle.clientName} (folder: ${folder}/) — ${bundle.includedSections.join(', ')}`,
      );
    }

    const categories = [
      dto.chats ? 'Chats' : null,
      dto.notes ? 'Notes' : null,
      dto.shifts ? 'Shifts' : null,
      dto.files ? 'Files' : null,
    ]
      .filter(Boolean)
      .join(', ');

    const masterReadme = [
      'RiverGrand multi-client audit export',
      `Generated: ${new Date().toISOString()}`,
      `Exported by user id: ${actor.id ?? ''}`,
      '',
      'This archive contains one folder per selected client. Each folder has',
      'the same layout as a single-client audit ZIP (CSV tables, optional',
      'files/ binaries, and a README).',
      '',
      `Selected categories: ${categories}`,
      '',
      'Clients included:',
      ...clientSummaries,
      '',
      'Open CSV files in Excel or LibreOffice Calc. Binary attachments live',
      "under each client's files/ folder (not as CSV rows).",
      '',
    ].join('\n');

    masterEntries.unshift({
      path: 'README.txt',
      data: masterReadme,
    });

    return {
      buffer: buildZipBuffer(masterEntries),
      filename: `clients_audit_${stamp}.zip`,
      contentType: 'application/zip',
    };
  }

  private assertAtLeastOneCategory(dto: ClientAuditExportDto): void {
    if (!dto.chats && !dto.notes && !dto.shifts && !dto.files) {
      throw new BadRequestException(
        'Select at least one category to export (chats, notes, shifts, or files).',
      );
    }
  }

  private async buildClientAuditBundle(
    patientId: string,
    orgId: string,
    dto: ClientAuditExportDto,
    actor: AuthTokenPayload,
  ): Promise<ClientAuditBundle> {
    const includeChats = Boolean(dto.chats);
    const includeNotes = Boolean(dto.notes);
    const includeShifts = Boolean(dto.shifts);
    const includeFiles = Boolean(dto.files);

    const patient = await this.patientRepository.findOne({
      where: { id: patientId, orgId, deletedAt: IsNull() },
    });
    if (!patient) {
      throw new NotFoundException(`Client not found: ${patientId}`);
    }

    const clientName =
      `${patient.firstName ?? ''} ${patient.lastName ?? ''}`.trim() ||
      'Unknown client';
    const clientLabel = this.safeFileToken(clientName || patientId);
    const auditBaseName = `${clientLabel}_audit`;
    const entries: ZipEntry[] = [];
    const includedSections: string[] = [];
    const manifestLines: string[] = [
      `Client audit export`,
      `Client: ${clientName}`,
      `Exported at: ${new Date().toISOString()}`,
      `Exported by user id: ${actor.id ?? ''}`,
      `Categories: ${[
        includeChats ? 'chats' : null,
        includeNotes ? 'notes' : null,
        includeShifts ? 'shifts' : null,
        includeFiles ? 'files' : null,
      ]
        .filter(Boolean)
        .join(', ')}`,
      '',
    ];

    if (includeChats) {
      includedSections.push('Chats');
      const { csv, rowCount, threadCount } = await this.buildChatsCsv(
        patientId,
        orgId,
        clientName,
      );
      const chatsPath = `${auditBaseName}_chats.csv`;
      const chatsCsv = this.ensureCsvHasVisibleRow(
        csv,
        clientName,
        threadCount === 0
          ? 'No chats found (no conversations tagged with this client)'
          : 'No chat messages found',
      );
      entries.push({ path: chatsPath, data: chatsCsv });
      manifestLines.push(
        `Included: ${chatsPath} (${rowCount} message(s) from ${threadCount} Client-tagged thread(s))`,
      );
      if (threadCount === 0) {
        manifestLines.push(
          `Note: ${chatsPath} has no chat data because no threads are tagged with this client.`,
        );
      }
    }

    if (includeNotes) {
      includedSections.push('Notes');
      const { csv, rowCount } = await this.buildNotesCsv(
        patientId,
        orgId,
        clientName,
      );
      const notesPath = `${auditBaseName}_notes.csv`;
      const notesCsv = this.ensureCsvHasVisibleRow(
        csv,
        clientName,
        'No notes found for this client',
      );
      entries.push({ path: notesPath, data: notesCsv });
      manifestLines.push(`Included: ${notesPath} (${rowCount} row(s))`);
    }

    if (includeShifts) {
      includedSections.push('Shifts');
      const shiftsCsvRaw = await this.buildShiftsCsv(
        patientId,
        orgId,
        clientName,
      );
      const shiftsPath = `${auditBaseName}_shifts.csv`;
      const shiftsCsv = this.ensureCsvHasVisibleRow(
        shiftsCsvRaw,
        clientName,
        'No dates of care / shifts found for this client',
      );
      entries.push({ path: shiftsPath, data: shiftsCsv });
      manifestLines.push(`Included: ${shiftsPath}`);
    }

    if (includeFiles) {
      includedSections.push('Files');
      const { fileEntries, notes } = await this.buildFilesPackage(
        patientId,
        orgId,
        clientName,
      );
      entries.push(...fileEntries);
      for (const note of notes) {
        manifestLines.push(note);
      }
      manifestLines.push(
        `Included: ${fileEntries.length} uploaded client file(s) under files/ (no files CSV — original documents only)`,
      );
    }

    entries.unshift({
      path: `${auditBaseName}_README.txt`,
      data: `${manifestLines.join('\n')}\n`,
    });

    return {
      clientLabel,
      clientName,
      entries,
      includedSections,
      hasBinaryFiles: includeFiles,
    };
  }

  private assertAdminOrSuperAdmin(actor: AuthTokenPayload): void {
    const role = actor.role as Roles | undefined;
    if (!role || ![Roles.ADMIN, Roles.SUPERADMIN].includes(role)) {
      throw new ForbiddenException(
        'Only Admin and SuperAdmin can export a client audit package.',
      );
    }
  }

  private safeFileToken(value: string): string {
    return value.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'client';
  }

  /** Header-only CSVs often open as a blank sheet in LibreOffice — always keep one visible row. */
  private ensureCsvHasVisibleRow(
    csv: string,
    clientName: string,
    emptyMessage: string,
  ): string {
    const parsed = parseCsv(csv);
    if (parsed.rows.length > 0) {
      return csv;
    }
    const headers =
      parsed.headers.length > 0 ? parsed.headers : ['Client Name', 'Notes'];
    const row: Record<string, string> = Object.fromEntries(
      headers.map((header) => [header, '']),
    );
    if (headers.includes('Client Name')) {
      row['Client Name'] = clientName;
    }
    if (headers.includes('Notes')) {
      row.Notes = emptyMessage;
    } else if (headers.includes('Message')) {
      row.Message = emptyMessage;
    } else if (headers.includes('Details')) {
      row.Details = emptyMessage;
    } else if (headers.length > 1) {
      row[headers[1]] = emptyMessage;
    } else {
      row[headers[0]] = emptyMessage;
    }
    return rowsToCsv(headers, [row]);
  }

  private personName(
    user?: {
      firstName?: string | null;
      lastName?: string | null;
      email?: string | null;
    } | null,
  ): string {
    if (!user) return '';
    const name = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
    return name || user.email || '';
  }

  private formatDate(value?: Date | string | null): string {
    if (!value) return '';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return String(value).slice(0, 10);
    }
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  private formatDateTime(value?: Date | string | null): string {
    if (!value) return '';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return String(value);
    }
    return date.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  private formatBytes(bytes?: number | null): string {
    if (bytes == null || Number.isNaN(bytes)) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  private async buildChatsCsv(
    patientId: string,
    orgId: string,
    clientName: string,
  ): Promise<{ csv: string; rowCount: number; threadCount: number }> {
    const headers = [
      'Client Name',
      'Conversation',
      'Sent At',
      'Sender',
      'Sender Email',
      'Sender Phone',
      'Message',
      'Updated At',
    ];

    // Client association is only via optional Action Center chat tags.
    const tags = await this.chatThreadTagRepository
      .createQueryBuilder('tag')
      .select('tag.thread_id', 'threadId')
      .where('tag.org_id = :orgId', { orgId })
      .andWhere('tag.tag_kind = :kind', { kind: ChatThreadTagKind.CLIENT })
      .andWhere('tag.reference_id = :patientId', { patientId })
      .getRawMany<{ threadId: string }>();

    const threadIds = [...new Set(tags.map((t) => t.threadId).filter(Boolean))];
    if (threadIds.length === 0) {
      return { csv: rowsToCsv(headers, []), rowCount: 0, threadCount: 0 };
    }

    const threads = await this.chatThreadRepository.find({
      where: { id: In(threadIds), orgId, deletedAt: IsNull() },
      select: ['id', 'title', 'threadType', 'lastMessageAt', 'createdAt'],
    });
    const threadById = new Map(threads.map((t) => [t.id, t]));
    const activeThreadIds = threads.map((t) => t.id);
    if (activeThreadIds.length === 0) {
      return { csv: rowsToCsv(headers, []), rowCount: 0, threadCount: 0 };
    }

    const messages = await this.chatMessageRepository.find({
      where: { threadId: In(activeThreadIds), deletedAt: IsNull() },
      relations: ['sender'],
      order: { createdAt: 'ASC' },
    });

    const rows = messages.map((m) => {
      const thread = threadById.get(m.threadId);
      return {
        'Client Name': clientName,
        Conversation: thread?.title?.trim() || 'Untitled conversation',
        'Sent At': this.formatDateTime(m.createdAt),
        Sender: this.personName(m.sender),
        'Sender Email': m.sender?.email ?? '',
        'Sender Phone': m.sender?.phone ?? '',
        Message: m.body ?? '',
        'Updated At': this.formatDateTime(m.updatedAt),
      };
    });

    return {
      csv: rowsToCsv(headers, rows),
      rowCount: rows.length,
      threadCount: activeThreadIds.length,
    };
  }

  private async buildNotesCsv(
    patientId: string,
    orgId: string,
    clientName: string,
  ): Promise<{ csv: string; rowCount: number }> {
    const headers = [
      'Client Name',
      'Type',
      'Date',
      'Author',
      'Author Email',
      'Item / Label',
      'Note Category',
      'Status',
      'Notes',
      'Concerns',
      'Date of Care',
      'Service Type',
      'Shift Started',
      'Shift Ended',
    ];

    const [calls, visits, goalComments, familyNotes] = await Promise.all([
      this.relationsCallRepository.find({
        where: { patientId, orgId },
        relations: ['recordedByUser'],
        order: { callDateTime: 'DESC' },
      }),
      this.visitRepository.find({
        where: { clientId: patientId, orgId, deletedAt: IsNull() },
        relations: ['dsp'],
        order: { startedAt: 'DESC' },
      }),
      this.shiftCarePlanItemRepository
        .createQueryBuilder('item')
        .innerJoinAndSelect('item.visit', 'goalVisit')
        .leftJoinAndSelect('item.completedByUser', 'completedByUser')
        .where('item.client_id = :patientId', { patientId })
        .andWhere('goalVisit.org_id = :orgId', { orgId })
        .andWhere('goalVisit.deleted_at IS NULL')
        .andWhere('item.comment IS NOT NULL')
        .andWhere(`BTRIM(item.comment) <> ''`)
        .orderBy('item.updated_at', 'DESC')
        .getMany(),
      this.familyFreeformNoteRepository
        .createQueryBuilder('note')
        .innerJoinAndSelect('note.visit', 'visit')
        .leftJoinAndSelect('note.authorUser', 'authorUser')
        .where('note.org_id = :orgId', { orgId })
        .andWhere('visit.patient_id = :patientId', { patientId })
        .andWhere('visit.deleted_at IS NULL')
        .andWhere(`BTRIM(note.content) <> ''`)
        .orderBy('note.created_at', 'DESC')
        .getMany(),
    ]);

    const rows: Array<Record<string, string>> = [];

    for (const call of calls) {
      rows.push({
        'Client Name': clientName,
        Type: 'Client relations call',
        Date: this.formatDateTime(call.callDateTime),
        Author: this.personName(call.recordedByUser),
        'Author Email': call.recordedByUser?.email ?? '',
        'Item / Label': '',
        'Note Category': '',
        Status: '',
        Notes: call.notes ?? '',
        Concerns: call.concerns ?? '',
        'Date of Care': '',
        'Service Type': '',
        'Shift Started': '',
        'Shift Ended': '',
      });
    }

    for (const visit of visits) {
      if (!visit.notes?.trim()) continue;
      rows.push({
        'Client Name': clientName,
        Type: 'Shift note',
        Date: this.formatDateTime(visit.startedAt ?? visit.dateOfService),
        Author: this.personName(visit.dsp),
        'Author Email': visit.dsp?.email ?? '',
        'Item / Label': visit.serviceType ?? '',
        'Note Category': '',
        Status: visit.status ?? '',
        Notes: visit.notes ?? '',
        Concerns: '',
        'Date of Care': this.formatDate(visit.dateOfService),
        'Service Type': visit.serviceType ?? '',
        'Shift Started': this.formatDateTime(visit.startedAt),
        'Shift Ended': this.formatDateTime(visit.endedAt),
      });
    }

    for (const item of goalComments) {
      rows.push({
        'Client Name': clientName,
        Type: 'Care plan comment',
        Date: this.formatDateTime(
          item.completedAt ?? item.updatedAt ?? item.createdAt,
        ),
        Author: this.personName(item.completedByUser),
        'Author Email': item.completedByUser?.email ?? '',
        'Item / Label': item.label ?? '',
        'Note Category': item.category ?? '',
        Status: item.status ?? '',
        Notes: item.comment ?? '',
        Concerns: '',
        'Date of Care': this.formatDate(item.visit?.dateOfService),
        'Service Type': item.visit?.serviceType ?? '',
        'Shift Started': this.formatDateTime(item.visit?.startedAt),
        'Shift Ended': this.formatDateTime(item.visit?.endedAt),
      });
    }

    for (const note of familyNotes) {
      const scopeLabel =
        note.noteScope === FamilyShiftFreeformNoteScope.CHECKLIST
          ? 'Checklist'
          : note.noteScope === FamilyShiftFreeformNoteScope.ITEM
            ? 'Care item'
            : 'Shift';
      rows.push({
        'Client Name': clientName,
        Type: 'Family note',
        Date: this.formatDateTime(note.createdAt),
        Author: this.personName(note.authorUser),
        'Author Email': note.authorUser?.email ?? '',
        'Item / Label': scopeLabel,
        'Note Category': note.noteScope ?? '',
        Status: '',
        Notes: note.content ?? '',
        Concerns: '',
        'Date of Care': this.formatDate(note.visit?.dateOfService),
        'Service Type': note.visit?.serviceType ?? '',
        'Shift Started': this.formatDateTime(note.visit?.startedAt),
        'Shift Ended': this.formatDateTime(note.visit?.endedAt),
      });
    }

    return { csv: rowsToCsv(headers, rows), rowCount: rows.length };
  }

  private async buildShiftsCsv(
    patientId: string,
    orgId: string,
    clientName: string,
  ): Promise<string> {
    const visits = await this.visitRepository.find({
      where: { clientId: patientId, orgId, deletedAt: IsNull() },
      relations: ['dsp'],
      order: { dateOfService: 'DESC', startedAt: 'DESC' },
    });

    const rows = visits.map((v) => ({
      'Client Name': clientName,
      'Date of Care': this.formatDate(v.dateOfService),
      Started: this.formatDateTime(v.startedAt),
      Ended: this.formatDateTime(v.endedAt),
      'Scheduled Start': this.formatDateTime(v.scheduledStartAt),
      'Scheduled End': this.formatDateTime(v.scheduledEndAt),
      Submitted: this.formatDateTime(v.submittedAt),
      Status: v.status ?? '',
      'Documentation Status': v.documentationStatus ?? '',
      'Service Type': v.serviceType ?? '',
      DSP: this.personName(v.dsp),
      'DSP Email': v.dsp?.email ?? '',
      Address: v.address ?? '',
      Notes: v.notes ?? '',
      'Client Present Note': v.clientPresentNote ?? '',
      'Follow Up Note': v.followUpNote ?? '',
      'Medication Reviewed Note': v.medicationReviewedNote ?? '',
      'Safety Check Note': v.safetyCheckNote ?? '',
      'Attestation Name': v.attestationName ?? '',
      Mileage: v.mileageAmount != null ? String(v.mileageAmount) : '',
      'Mileage Destinations': v.mileageDestinations ?? '',
      'Mileage Supported Need': v.mileageSupportedNeed ?? '',
      'Mileage Review Status': v.mileageReviewStatus ?? '',
      'AI Summary': v.aiSummary ?? '',
      'AI Validation Status': v.aiValidationStatus ?? '',
      'AI Incident Detected': v.aiIncidentDetected ? 'Yes' : 'No',
      'Rejection Reason': v.rejectionReason ?? '',
      'Rejected At': this.formatDateTime(v.rejectedAt),
    }));

    return rowsToCsv(
      [
        'Client Name',
        'Date of Care',
        'Started',
        'Ended',
        'Scheduled Start',
        'Scheduled End',
        'Submitted',
        'Status',
        'Documentation Status',
        'Service Type',
        'DSP',
        'DSP Email',
        'Address',
        'Notes',
        'Client Present Note',
        'Follow Up Note',
        'Medication Reviewed Note',
        'Safety Check Note',
        'Attestation Name',
        'Mileage',
        'Mileage Destinations',
        'Mileage Supported Need',
        'Mileage Review Status',
        'AI Summary',
        'AI Validation Status',
        'AI Incident Detected',
        'Rejection Reason',
        'Rejected At',
      ],
      rows,
    );
  }

  private async buildFilesPackage(
    patientId: string,
    orgId: string,
    clientName: string,
  ): Promise<{
    fileEntries: ZipEntry[];
    notes: string[];
  }> {
    void clientName;
    const visitIds = (
      await this.visitRepository.find({
        where: { clientId: patientId, orgId, deletedAt: IsNull() },
        select: ['id'],
      })
    ).map((v) => v.id);

    const patientFiles = await this.fileRepository.find({
      where: {
        orgId,
        relatedEntityType: FileRelatedEntityType.PATIENT,
        relatedEntityId: patientId,
        deletedAt: IsNull(),
      },
      relations: ['clientFileType'],
      order: { createdAt: 'DESC' },
    });

    const shiftFiles =
      visitIds.length > 0
        ? await this.fileRepository.find({
            where: {
              orgId,
              relatedEntityType: FileRelatedEntityType.SHIFT,
              relatedEntityId: In(visitIds),
              deletedAt: IsNull(),
            },
            relations: ['clientFileType'],
            order: { createdAt: 'DESC' },
          })
        : [];

    const allFiles = [...patientFiles, ...shiftFiles];
    const notes: string[] = [];
    const fileEntries: ZipEntry[] = [];
    const usedPaths = new Set<string>();
    let totalBytes = 0;

    const folderForType = (type: FileRelatedEntityType) => {
      if (type === FileRelatedEntityType.PATIENT) return 'Client documents';
      if (type === FileRelatedEntityType.SHIFT) return 'Shift documents';
      return 'Other documents';
    };

    const uniqueZipPath = (folder: string, originalFilename: string) => {
      const safeName =
        originalFilename.replace(/[\\/]+/g, '_').trim() || 'file';
      let candidate = `files/${folder}/${safeName}`;
      let counter = 2;
      while (usedPaths.has(candidate.toLowerCase())) {
        const dot = safeName.lastIndexOf('.');
        const base = dot > 0 ? safeName.slice(0, dot) : safeName;
        const ext = dot > 0 ? safeName.slice(dot) : '';
        candidate = `files/${folder}/${base} (${counter})${ext}`;
        counter += 1;
      }
      usedPaths.add(candidate.toLowerCase());
      return candidate;
    };

    for (const file of allFiles) {
      if ((file.byteSize ?? 0) > MAX_FILE_BYTES) {
        notes.push(
          `Skipped ${file.originalFilename} (file too large to include).`,
        );
        continue;
      }
      if (totalBytes + (file.byteSize ?? 0) > MAX_TOTAL_FILE_BYTES) {
        notes.push(
          `Skipped ${file.originalFilename} (export size limit reached).`,
        );
        continue;
      }

      try {
        const { buffer } = await this.filesService.readBufferForOrg(
          file.id,
          orgId,
        );
        const folder = folderForType(file.relatedEntityType);
        const zipPath = uniqueZipPath(folder, file.originalFilename);
        fileEntries.push({ path: zipPath, data: buffer });
        totalBytes += buffer.length;
      } catch {
        notes.push(`Could not read file ${file.originalFilename}`);
      }
    }

    if (allFiles.length === 0) {
      notes.push('No uploaded client files found.');
    }

    return { fileEntries, notes };
  }
}

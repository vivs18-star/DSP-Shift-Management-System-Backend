import {
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { CHECKLIST_ERROR_CODES } from './client-checklist.errors';
import {
  ClientChecklistService,
  MAX_CHARS_PER_DOCUMENT,
} from './client-checklist.service';

async function expectCoded(
  promise: Promise<unknown>,
  Ctor: new (...args: never[]) => HttpException,
  code: string,
) {
  await expect(promise).rejects.toBeInstanceOf(Ctor);
  await promise.catch((error: HttpException) => {
    expect(error.getResponse()).toEqual(expect.objectContaining({ code }));
  });
}

const CLIENT_ID = '11111111-1111-1111-1111-111111111111';
const FILE_ISP = '22222222-2222-2222-2222-222222222222';
const FILE_RISK = '33333333-3333-3333-3333-333333333333';
const FILE_CARE = '44444444-4444-4444-4444-444444444444';
const TYPE_ISP = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

function makeFile(overrides: Record<string, unknown>) {
  return {
    id: FILE_ISP,
    originalFilename: 'isp.pdf',
    mimeType: 'application/pdf',
    clientFileTypeId: TYPE_ISP,
    documentType: 'ISP',
    expiresAt: null,
    relatedEntityType: FileRelatedEntityType.PATIENT,
    relatedEntityId: CLIENT_ID,
    isCurrent: true,
    versionNumber: 1,
    updatedAt: new Date('2026-08-01'),
    ...overrides,
  };
}

describe('ClientChecklistService', () => {
  const patientRepo = { findOne: jest.fn() };
  const fileRepo = { findOne: jest.fn() };
  const clientFileTypeRepo = { find: jest.fn() };
  const filesService = { readBufferForOrg: jest.fn() };
  const documentTextExtractor = {
    extractFromBuffer: jest.fn(),
    inspect: jest.fn(),
  };
  const shiftSummaryClient = {
    generateClientChecklistFromDocuments: jest.fn(),
  };

  const service = new ClientChecklistService(
    patientRepo as never,
    fileRepo as never,
    clientFileTypeRepo as never,
    filesService as never,
    documentTextExtractor as never,
    shiftSummaryClient as never,
  );

  const fastapiSuggestions = {
    suggestions: [
      {
        label: 'Support community access',
        category: 'SUPPORT_NEEDS',
        actionable: true,
        frequency_kind: 'WEEKLY',
        interval_hours: null,
        times_per_day: null,
        comment_required: false,
        time_required: false,
        confidence: 0.88,
        source_file_id: FILE_ISP,
        source_filename: 'isp.pdf',
        source_category: 'ISP',
        evidence_excerpt: 'Community access weekly.',
        rationale: 'Listed in ISP.',
      },
    ],
    usage: { total_tokens: 40 },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    patientRepo.findOne.mockResolvedValue({
      id: CLIENT_ID,
      firstName: 'Ada',
      lastName: 'Client',
      carePlanLabels: [
        { label: 'Existing goal', category: 'GOALS' },
        { label: '  ', category: 'CHECKLIST' },
      ],
    });
    clientFileTypeRepo.find.mockResolvedValue([
      { id: TYPE_ISP, name: 'ISP' },
      { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', name: 'Risk Plan' },
      { id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', name: 'Care Plan' },
    ]);
    fileRepo.findOne.mockResolvedValue(
      makeFile({
        id: FILE_ISP,
        originalFilename: 'isp.pdf',
        documentType: 'ISP',
      }),
    );
    filesService.readBufferForOrg.mockImplementation((id: string) =>
      Promise.resolve({
        record: makeFile({ id }),
        buffer: Buffer.from('%PDF-1.4'),
      }),
    );
    documentTextExtractor.extractFromBuffer.mockResolvedValue({
      ok: true,
      text: 'Community access weekly.',
    });
    shiftSummaryClient.generateClientChecklistFromDocuments.mockResolvedValue({
      data: fastapiSuggestions,
      requestId: 'req-1',
    });
  });

  it('rejects unknown clients without calling the AI service', async () => {
    patientRepo.findOne.mockResolvedValue(null);
    await expectCoded(
      service.run({ clientId: CLIENT_ID, fileId: FILE_ISP }, 'org-1', 'user-1'),
      NotFoundException,
      CHECKLIST_ERROR_CODES.CLIENT_NOT_FOUND,
    );
    expect(
      shiftSummaryClient.generateClientChecklistFromDocuments,
    ).not.toHaveBeenCalled();
  });

  it('errors when the selected document is missing', async () => {
    fileRepo.findOne.mockResolvedValue(null);
    await expectCoded(
      service.run({ clientId: CLIENT_ID, fileId: FILE_ISP }, 'org-1', 'user-1'),
      BadRequestException,
      CHECKLIST_ERROR_CODES.DOC_NOT_FOUND,
    );
  });

  it('errors when the selected document is expired', async () => {
    fileRepo.findOne.mockResolvedValue(
      makeFile({ id: FILE_CARE, expiresAt: '2000-01-01' }),
    );
    await expectCoded(
      service.run(
        { clientId: CLIENT_ID, fileId: FILE_CARE },
        'org-1',
        'user-1',
      ),
      BadRequestException,
      CHECKLIST_ERROR_CODES.DOC_EXPIRED,
    );
  });

  it('accepts any current client document, not only ISP, Risk Plan, or Care Plan', async () => {
    fileRepo.findOne.mockResolvedValue(
      makeFile({
        id: FILE_ISP,
        originalFilename: 'notes.pdf',
        clientFileTypeId: null,
        documentType: 'Other',
      }),
    );

    const result = await service.run(
      { clientId: CLIENT_ID, fileId: FILE_ISP },
      'org-1',
      'user-1',
    );

    const body =
      shiftSummaryClient.generateClientChecklistFromDocuments.mock.calls[0][0];
    expect(body.documents[0]).toEqual(
      expect.objectContaining({
        file_id: FILE_ISP,
        category: 'Other',
        filename: 'notes.pdf',
      }),
    );
    expect(result.documentsUsed[0].category).toBe('Other');
  });

  it('uses Document when the selected file has no type label', async () => {
    fileRepo.findOne.mockResolvedValue(
      makeFile({
        id: FILE_ISP,
        originalFilename: 'untitled.pdf',
        clientFileTypeId: null,
        documentType: null,
      }),
    );

    await service.run(
      { clientId: CLIENT_ID, fileId: FILE_ISP },
      'org-1',
      'user-1',
    );

    const body =
      shiftSummaryClient.generateClientChecklistFromDocuments.mock.calls[0][0];
    expect(body.documents[0].category).toBe('Document');
  });

  it('forwards only the selected document in snake-case', async () => {
    const result = await service.run(
      { clientId: CLIENT_ID, fileId: FILE_ISP },
      'org-1',
      'user-1',
    );

    expect(patientRepo.findOne).toHaveBeenCalledWith({
      where: { id: CLIENT_ID, orgId: 'org-1' },
      select: ['id', 'firstName', 'lastName', 'carePlanLabels'],
    });
    expect(
      shiftSummaryClient.generateClientChecklistFromDocuments,
    ).toHaveBeenCalledWith(
      {
        client_id: CLIENT_ID,
        client_name: 'Ada Client',
        documents: [
          {
            file_id: FILE_ISP,
            category: 'ISP',
            filename: 'isp.pdf',
            text: 'Community access weekly.',
          },
        ],
        existing_items: [{ label: 'Existing goal', category: 'GOALS' }],
      },
      { orgId: 'org-1', userId: 'user-1' },
    );
    expect(result.suggestions).toEqual([
      {
        label: 'Support community access',
        category: 'SUPPORT_NEEDS_ADL_IADL',
        actionable: true,
        frequencyKind: 'WEEKLY',
        intervalHours: null,
        timesPerDay: null,
        commentRequired: false,
        timeRequired: false,
        confidence: 0.88,
        sourceFileId: FILE_ISP,
        sourceFilename: 'isp.pdf',
        sourceCategory: 'ISP',
        evidenceExcerpt: 'Community access weekly.',
        rationale: 'Listed in ISP.',
      },
    ]);
    expect(result.usage).toEqual(fastapiSuggestions.usage);
    expect(result.documentsUsed).toEqual([
      {
        fileId: FILE_ISP,
        category: 'ISP',
        filename: 'isp.pdf',
        status: 'used',
        extractedChars: 'Community access weekly.'.length,
        truncated: false,
      },
    ]);
  });

  it('errors when the selected document is unsupported or image-only', async () => {
    documentTextExtractor.extractFromBuffer.mockResolvedValue({
      ok: false,
      reason: 'image_only',
    });
    await expectCoded(
      service.run({ clientId: CLIENT_ID, fileId: FILE_ISP }, 'org-1', 'user-1'),
      BadRequestException,
      CHECKLIST_ERROR_CODES.DOC_UNREADABLE,
    );
    expect(
      shiftSummaryClient.generateClientChecklistFromDocuments,
    ).not.toHaveBeenCalled();
  });

  it('maps an AI timeout to CHECKLIST_GENERATE_TIMEOUT', async () => {
    shiftSummaryClient.generateClientChecklistFromDocuments.mockRejectedValue(
      new GatewayTimeoutException('AI service request timed out'),
    );

    await expectCoded(
      service.run({ clientId: CLIENT_ID, fileId: FILE_ISP }, 'org-1', 'user-1'),
      GatewayTimeoutException,
      CHECKLIST_ERROR_CODES.GENERATE_TIMEOUT,
    );
  });

  it('does not read other client documents when one file is selected', async () => {
    fileRepo.findOne.mockResolvedValue(
      makeFile({
        id: FILE_RISK,
        originalFilename: 'risk.pdf',
        mimeType: 'application/pdf',
        documentType: 'Risk Plan',
        clientFileTypeId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      }),
    );
    documentTextExtractor.extractFromBuffer.mockResolvedValue({
      ok: true,
      text: 'Fall risk in bathroom.',
    });

    await service.run(
      { clientId: CLIENT_ID, fileId: FILE_RISK },
      'org-1',
      'user-1',
    );

    expect(fileRepo.findOne).toHaveBeenCalledTimes(1);
    expect(filesService.readBufferForOrg).toHaveBeenCalledWith(
      FILE_RISK,
      'org-1',
    );
    const body =
      shiftSummaryClient.generateClientChecklistFromDocuments.mock.calls[0][0];
    expect(body.documents).toEqual([
      {
        file_id: FILE_RISK,
        category: 'Risk Plan',
        filename: 'risk.pdf',
        text: 'Fall risk in bathroom.',
      },
    ]);
  });

  it('caps extracted characters on the selected document', async () => {
    documentTextExtractor.extractFromBuffer.mockResolvedValue({
      ok: true,
      text: 'A'.repeat(MAX_CHARS_PER_DOCUMENT + 25),
    });

    const result = await service.run(
      { clientId: CLIENT_ID, fileId: FILE_ISP },
      'org-1',
      'user-1',
    );

    const body =
      shiftSummaryClient.generateClientChecklistFromDocuments.mock.calls[0][0];
    expect(body.documents).toHaveLength(1);
    expect(body.documents[0].text).toHaveLength(MAX_CHARS_PER_DOCUMENT);
    expect(result.documentsUsed[0].truncated).toBe(true);
  });

  it('signals the generating stage before calling the AI service', async () => {
    const order: string[] = [];
    shiftSummaryClient.generateClientChecklistFromDocuments.mockImplementation(
      () => {
        order.push('ai');
        return Promise.resolve({ data: fastapiSuggestions, requestId: 'r' });
      },
    );

    await service.run(
      { clientId: CLIENT_ID, fileId: FILE_ISP },
      'org-1',
      'user-1',
      {
        onGenerating: () => {
          order.push('generating');
        },
      },
    );

    expect(order).toEqual(['generating', 'ai']);
  });

  it('forwards OCR progress to the extractor', async () => {
    const onOcrProgress = jest.fn();
    await service.run(
      { clientId: CLIENT_ID, fileId: FILE_ISP },
      'org-1',
      'user-1',
      { onOcrProgress },
    );
    expect(documentTextExtractor.extractFromBuffer).toHaveBeenCalledWith(
      expect.any(Buffer),
      'isp.pdf',
      'application/pdf',
      expect.objectContaining({ onOcrProgress }),
    );
  });

  it('loadSource validates without reading the document', async () => {
    const source = await service.loadSource(
      { clientId: CLIENT_ID, fileId: FILE_ISP },
      'org-1',
    );
    expect(source.category).toBe('ISP');
    expect(filesService.readBufferForOrg).not.toHaveBeenCalled();
  });

  it('inspectSource probes the client file', async () => {
    const inspection = {
      kind: 'pdf',
      totalPages: 3,
      scannedPages: 2,
      textChars: 40,
    };
    documentTextExtractor.inspect.mockResolvedValue(inspection);
    const file = makeFile({ id: FILE_ISP });

    await expect(
      service.inspectSource(file as never, CLIENT_ID, 'org-1'),
    ).resolves.toEqual(inspection);
  });

  it('inspectSource returns null for files belonging to another client', async () => {
    filesService.readBufferForOrg.mockResolvedValue({
      record: makeFile({ relatedEntityId: 'other-client' }),
      buffer: Buffer.from('%PDF-1.4'),
    });
    await expect(
      service.inspectSource(makeFile({}) as never, CLIENT_ID, 'org-1'),
    ).resolves.toBeNull();
    expect(documentTextExtractor.inspect).not.toHaveBeenCalled();
  });

  it('does not call any suggestion persistence APIs', async () => {
    await service.run(
      { clientId: CLIENT_ID, fileId: FILE_ISP },
      'org-1',
      'user-1',
    );
    expect(Object.keys(shiftSummaryClient)).toEqual([
      'generateClientChecklistFromDocuments',
    ]);
  });
});

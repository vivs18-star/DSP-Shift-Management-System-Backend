import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Roles } from '@common/constants';
import { CommonPaginationOptionType } from '@common/types';
import { successResponse } from '@common/utils';
import { FormTemplate } from '@modules/form-template/entities/form-template.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { CreateFormFolderDto } from './dto/create-form-folder.dto';
import { UpdateFormFolderDto } from './dto/update-form-folder.dto';
import { FormFolder } from './entities/form-folder.entity';

const ADMIN_FORM_ROLES = new Set<string>([Roles.ADMIN, Roles.SUPERADMIN]);

function canManageAllFormFolders(role?: string | null) {
  return !!role && ADMIN_FORM_ROLES.has(role.toUpperCase());
}

function requireOrgId(orgId: string | undefined): string {
  if (!orgId) {
    throw new BadRequestException('Organization context is required');
  }
  return orgId;
}

type FolderTreeNode = {
  id: string;
  name: string;
  parentId: string | null;
  depth: number;
  isSystem: boolean;
  templateCount: number;
  children: FolderTreeNode[];
};

type FolderContentsPagination = CommonPaginationOptionType & {
  options?: {
    page?: number;
    limit?: number;
    search?: string;
    sortColumn?: string;
    sortOrder?: string;
    all?: boolean;
  };
};

@Injectable()
export class FormFolderService {
  constructor(
    @InjectRepository(FormFolder)
    private readonly folderRepo: Repository<FormFolder>,
    @InjectRepository(FormTemplate)
    private readonly templateRepo: Repository<FormTemplate>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
  ) {}

  async findAll(orgId: string) {
    const org = requireOrgId(orgId);
    const folders = await this.folderRepo.find({
      where: { orgId: org, isActive: true },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    return successResponse(folders, 'Form folders fetched');
  }

  async findOne(orgId: string, id: string) {
    const org = requireOrgId(orgId);
    const folder = await this.folderRepo.findOne({
      where: { id, orgId: org, isActive: true },
    });
    if (!folder) {
      throw new NotFoundException('Form folder not found');
    }

    const [templateCount, childCount] = await Promise.all([
      this.templateRepo.count({ where: { orgId: org, folderId: id } }),
      this.folderRepo.count({
        where: { orgId: org, parentId: id, isActive: true },
      }),
    ]);

    return successResponse(
      { ...folder, templateCount, childCount },
      'Form folder fetched',
    );
  }

  async getTree(orgId: string, roleId?: string | null, role?: string | null) {
    const org = requireOrgId(orgId);
    const folders = await this.buildAccessibleFoldersQuery(
      org,
      roleId,
      role,
    ).getMany();
    const templateCounts = await this.getTemplateCounts(
      org,
      folders.map((folder) => folder.id),
    );
    const tree = this.buildTree(folders, templateCounts);
    return successResponse(tree, 'Form folder tree fetched');
  }

  async getFolderContents(
    orgId: string,
    folderId: string,
    roleId?: string | null,
    role?: string | null,
    pagination?: FolderContentsPagination,
  ) {
    const org = requireOrgId(orgId);
    await this.requireAccessibleFolder(org, folderId, roleId, role);

    const childFolders = await this.buildAccessibleFoldersQuery(
      org,
      roleId,
      role,
    )
      .andWhere('folder.parent_id = :folderId', { folderId })
      .getMany();

    const childFolderIds = childFolders.map((folder) => folder.id);
    const [templateCounts, childCounts] = await Promise.all([
      this.getTemplateCounts(org, childFolderIds),
      this.getChildCounts(org, childFolderIds),
    ]);

    const folders = childFolders.map((folder) => ({
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId,
      depth: folder.depth,
      isSystem: folder.isSystem,
      sortOrder: folder.sortOrder,
      templateCount: templateCounts.get(folder.id) ?? 0,
      childCount: childCounts.get(folder.id) ?? 0,
    }));

    const templateQuery = this.templateRepo
      .createQueryBuilder('template')
      .leftJoinAndSelect('template.createdBy', 'createdBy')
      .where('template.org_id = :orgId', { orgId: org })
      .andWhere('template.folder_id = :folderId', { folderId })
      .orderBy('template.updated_at', 'DESC');

    const { options: { page = 1, limit = 10, search = '', all = false } = {} } =
      pagination ?? {};

    if (search) {
      templateQuery.andWhere('template.name ILIKE :search', {
        search: `%${search}%`,
      });
    }

    if (!pagination || all) {
      const templates = await templateQuery.getMany();
      return successResponse({ folders, templates }, 'Folder contents fetched');
    }

    const pageNum = Number(page);
    const limitNum = Number(limit);
    const skip = (pageNum - 1) * limitNum;
    const [rows, total] = await templateQuery
      .skip(skip)
      .take(limitNum)
      .getManyAndCount();

    return successResponse(
      {
        folders,
        templates: {
          rows,
          total,
          page: pageNum,
          limit: limitNum,
          hasMore: skip + rows.length < total,
        },
      },
      'Folder contents fetched',
    );
  }

  async create(orgId: string, userId: string, dto: CreateFormFolderDto) {
    const org = requireOrgId(orgId);
    const name = dto.name.trim();
    if (!name) {
      throw new ConflictException('Folder name is required');
    }

    let depth = 1;
    let roleIds: string[];
    let parentId: string | null = null;

    if (dto.parentId) {
      const parent = await this.folderRepo.findOne({
        where: { id: dto.parentId, orgId: org, isActive: true },
      });
      if (!parent) {
        throw new NotFoundException('Parent folder not found');
      }
      if (parent.depth >= 3) {
        throw new BadRequestException('Maximum folder depth is 3 levels');
      }
      depth = parent.depth + 1;
      parentId = parent.id;
      roleIds =
        dto.roleIds === undefined
          ? [...parent.roleIds]
          : await this.normalizeRoleIds(dto.roleIds);
    } else {
      roleIds = await this.normalizeRoleIds(dto.roleIds ?? []);
    }

    await this.assertUniqueFolderName(org, parentId, name);

    const folder = this.folderRepo.create({
      orgId: org,
      name,
      parentId,
      depth,
      roleIds,
      createdBy: userId,
      isSystem: false,
    });
    const saved = await this.folderRepo.save(folder);
    return successResponse(saved, 'Form folder created');
  }

  async update(orgId: string, id: string, dto: UpdateFormFolderDto) {
    const org = requireOrgId(orgId);
    const folder = await this.folderRepo.findOne({
      where: { id, orgId: org, isActive: true },
    });
    if (!folder) {
      throw new NotFoundException('Form folder not found');
    }

    if (dto.name !== undefined) {
      if (folder.isSystem) {
        throw new ForbiddenException('System folders cannot be renamed');
      }
      const name = dto.name.trim();
      if (!name) {
        throw new ConflictException('Folder name is required');
      }
      if (name !== folder.name) {
        await this.assertUniqueFolderName(org, folder.parentId, name, id);
        folder.name = name;
      }
    }

    if (dto.roleIds !== undefined) {
      folder.roleIds = await this.normalizeRoleIds(dto.roleIds);
    }

    if (dto.sortOrder !== undefined) {
      folder.sortOrder = dto.sortOrder;
    }

    const saved = await this.folderRepo.save(folder);
    return successResponse(saved, 'Form folder updated');
  }

  async remove(orgId: string, id: string) {
    const org = requireOrgId(orgId);
    const folder = await this.folderRepo.findOne({
      where: { id, orgId: org, isActive: true },
    });
    if (!folder) {
      throw new NotFoundException('Form folder not found');
    }

    if (folder.isSystem) {
      throw new ForbiddenException('System default folders cannot be deleted');
    }

    const childCount = await this.folderRepo.count({
      where: { orgId: org, parentId: id, isActive: true },
    });
    if (childCount > 0) {
      throw new ForbiddenException(
        'Remove or move all subfolders before deleting this folder',
      );
    }

    const hasTemplates = await this.templateRepo.exists({
      where: { orgId: org, folderId: id },
    });
    if (hasTemplates) {
      throw new ForbiddenException(
        'Move all templates to another folder before deleting',
      );
    }

    await this.folderRepo.remove(folder);
    return successResponse({ id }, 'Form folder deleted');
  }

  private buildAccessibleFoldersQuery(
    orgId: string,
    roleId?: string | null,
    role?: string | null,
  ) {
    const query = this.folderRepo
      .createQueryBuilder('folder')
      .where('folder.org_id = :orgId', { orgId })
      .andWhere('folder.is_active = true')
      .orderBy('folder.sort_order', 'ASC')
      .addOrderBy('folder.created_at', 'ASC');

    if (!canManageAllFormFolders(role)) {
      if (!roleId) {
        query.andWhere('1 = 0');
      } else {
        query.andWhere('CAST(:roleId AS uuid) = ANY(folder.role_ids)', {
          roleId,
        });
      }
    }

    return query;
  }

  private async requireAccessibleFolder(
    orgId: string,
    folderId: string,
    roleId?: string | null,
    role?: string | null,
  ) {
    const folder = await this.folderRepo.findOne({
      where: { id: folderId, orgId, isActive: true },
    });
    if (!folder) {
      throw new NotFoundException('Form folder not found');
    }

    if (!canManageAllFormFolders(role)) {
      if (!roleId || !folder.roleIds.includes(roleId)) {
        throw new NotFoundException('Form folder not found');
      }
    }

    return folder;
  }

  private async assertUniqueFolderName(
    orgId: string,
    parentId: string | null,
    name: string,
    excludeId?: string,
  ) {
    const query = this.folderRepo
      .createQueryBuilder('folder')
      .where('folder.org_id = :orgId', { orgId })
      .andWhere('folder.is_active = true')
      .andWhere('folder.name = :name', { name });

    if (parentId) {
      query.andWhere('folder.parent_id = :parentId', { parentId });
    } else {
      query.andWhere('folder.parent_id IS NULL');
    }

    if (excludeId) {
      query.andWhere('folder.id != :excludeId', { excludeId });
    }

    const existing = await query.getOne();
    if (existing) {
      throw new ConflictException(
        `A folder named "${name}" already exists at this level`,
      );
    }
  }

  private async getTemplateCounts(orgId: string, folderIds: string[]) {
    const counts = new Map<string, number>();
    if (folderIds.length === 0) {
      return counts;
    }

    const rows = await this.templateRepo
      .createQueryBuilder('template')
      .select('template.folder_id', 'folderId')
      .addSelect('COUNT(*)', 'count')
      .where('template.org_id = :orgId', { orgId })
      .andWhere('template.folder_id IN (:...folderIds)', { folderIds })
      .groupBy('template.folder_id')
      .getRawMany<{ folderId: string; count: string }>();

    for (const row of rows) {
      counts.set(row.folderId, Number(row.count));
    }
    return counts;
  }

  private async getChildCounts(orgId: string, folderIds: string[]) {
    const counts = new Map<string, number>();
    if (folderIds.length === 0) {
      return counts;
    }

    const rows = await this.folderRepo
      .createQueryBuilder('folder')
      .select('folder.parent_id', 'parentId')
      .addSelect('COUNT(*)', 'count')
      .where('folder.org_id = :orgId', { orgId })
      .andWhere('folder.is_active = true')
      .andWhere('folder.parent_id IN (:...folderIds)', { folderIds })
      .groupBy('folder.parent_id')
      .getRawMany<{ parentId: string; count: string }>();

    for (const row of rows) {
      counts.set(row.parentId, Number(row.count));
    }
    return counts;
  }

  private buildTree(
    folders: FormFolder[],
    templateCounts: Map<string, number>,
  ): FolderTreeNode[] {
    const nodeMap = new Map<string, FolderTreeNode>();
    const roots: FolderTreeNode[] = [];

    for (const folder of folders) {
      nodeMap.set(folder.id, {
        id: folder.id,
        name: folder.name,
        parentId: folder.parentId,
        depth: folder.depth,
        isSystem: folder.isSystem,
        templateCount: templateCounts.get(folder.id) ?? 0,
        children: [],
      });
    }

    for (const folder of folders) {
      const node = nodeMap.get(folder.id)!;
      if (folder.parentId && nodeMap.has(folder.parentId)) {
        nodeMap.get(folder.parentId)!.children.push(node);
      } else if (!folder.parentId) {
        roots.push(node);
      } else {
        roots.push(node);
      }
    }

    return roots;
  }

  private async normalizeRoleIds(roleIds: string[]) {
    const uniqueRoleIds = Array.from(new Set(roleIds));
    if (uniqueRoleIds.length === 0) {
      throw new ConflictException('Select at least one role for this folder');
    }

    const count = await this.roleRepo.count({
      where: uniqueRoleIds.map((id) => ({ id })),
    });
    if (count !== uniqueRoleIds.length) {
      throw new ConflictException('One or more selected roles are invalid');
    }
    return uniqueRoleIds;
  }
}

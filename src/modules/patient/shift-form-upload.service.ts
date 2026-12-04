import { Injectable, NotFoundException } from '@nestjs/common';
import { successResponse } from '@common/utils';
import type { AuthTokenPayload } from '@common/types';
import { FileRelatedEntityType } from '@modules/files/file-related-entity.enum';
import { FilesService } from '@modules/files/files.service';

@Injectable()
export class ShiftFormUploadService {
  constructor(private readonly filesService: FilesService) {}

  async listFileNamesForDsp(dspId: string, user: AuthTokenPayload) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization not found');
    }

    await this.filesService.assertCanAttachRelatedEntity(
      user,
      FileRelatedEntityType.DSP,
      dspId,
    );

    const result = await this.filesService.findAllForOrg(user, {
      page: 1,
      limit: 100,
      relatedDspId: dspId,
      documentType: 'Shift Form',
    });

    const files = (result.data ?? [])
      .filter((row) => (row.tags ?? []).includes('uploaded'))
      .map((row) => ({
        name: row.originalFilename,
      }));

    return successResponse({ files }, 'Shift form files fetched');
  }
}

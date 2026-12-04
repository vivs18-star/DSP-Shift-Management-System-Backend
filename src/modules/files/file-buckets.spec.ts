import { BadRequestException } from '@nestjs/common';
import { FileRelatedEntityType } from './file-related-entity.enum';
import {
  parseFileRelatedEntityType,
  sortTypeBuckets,
  systemRecordKeySql,
} from './file-buckets';

describe('file buckets', () => {
  it('parses related entity types and rejects unknown values', () => {
    expect(parseFileRelatedEntityType('  ')).toBeUndefined();
    expect(parseFileRelatedEntityType('dsp')).toBe(FileRelatedEntityType.DSP);
    expect(parseFileRelatedEntityType('SYSTEM')).toBe(
      FileRelatedEntityType.SYSTEM,
    );
    expect(() => parseFileRelatedEntityType('NOPE')).toThrow(
      BadRequestException,
    );
  });

  it('orders client, DSP, coordinator, and system ahead of other types', () => {
    const sorted = sortTypeBuckets([
      {
        relatedEntityType: FileRelatedEntityType.SHIFT,
        fileCount: 1,
        recordCount: 1,
      },
      {
        relatedEntityType: FileRelatedEntityType.SYSTEM,
        fileCount: 4,
        recordCount: 2,
      },
      {
        relatedEntityType: FileRelatedEntityType.DSP,
        fileCount: 2,
        recordCount: 1,
      },
      {
        relatedEntityType: FileRelatedEntityType.PATIENT,
        fileCount: 3,
        recordCount: 2,
      },
    ]);

    expect(sorted.map((row) => row.relatedEntityType)).toEqual([
      FileRelatedEntityType.PATIENT,
      FileRelatedEntityType.DSP,
      FileRelatedEntityType.SYSTEM,
      FileRelatedEntityType.SHIFT,
    ]);
  });

  it('splits system files by the first tag and leaves other types on entity id', () => {
    expect(systemRecordKeySql('f')).toContain(FileRelatedEntityType.SYSTEM);
    expect(systemRecordKeySql('f')).toContain('tags[1]');
    expect(systemRecordKeySql('f')).not.toContain('::');
  });
});

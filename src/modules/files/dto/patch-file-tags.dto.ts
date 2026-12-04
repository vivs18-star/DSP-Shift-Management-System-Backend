import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';

const MAX_TAGS = 50;
const MAX_TAG_LEN = 80;

export class PatchFileTagsDto {
  @IsArray()
  @ArrayMaxSize(MAX_TAGS)
  @IsString({ each: true })
  @MaxLength(MAX_TAG_LEN, { each: true })
  tags: string[];
}

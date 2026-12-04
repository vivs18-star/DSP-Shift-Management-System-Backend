import { ArrayMinSize, IsArray, IsEnum, IsUUID } from 'class-validator';
import { SystemConfigCategory } from '../entities/system-config.entity';

export class ReorderSystemConfigDto {
  @IsEnum(SystemConfigCategory)
  category: SystemConfigCategory;

  @IsArray()
  @ArrayMinSize(1)
  @IsUUID('4', { each: true })
  orderedIds: string[];
}

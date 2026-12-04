import { ArrayNotEmpty, IsArray, IsUUID } from 'class-validator';

export class SendShiftFormDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('4', { each: true })
  dspIds: string[];
}

import { IsString, IsUUID, MinLength } from 'class-validator';

export class CreateShiftEmergencyReportDto {
  @IsUUID()
  visitId: string;

  @IsString()
  @MinLength(1)
  whatHappened: string;
}

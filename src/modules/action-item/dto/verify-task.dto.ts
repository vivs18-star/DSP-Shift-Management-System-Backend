import { IsEnum, IsOptional, IsString, ValidateIf } from 'class-validator';

export enum VerifyDecision {
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export class VerifyTaskDto {
  @IsEnum(VerifyDecision)
  decision: VerifyDecision;

  @ValidateIf((o) => o.decision === VerifyDecision.REJECTED)
  @IsString()
  rejectionReason?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

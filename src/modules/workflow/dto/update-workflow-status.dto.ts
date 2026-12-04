import { IsEnum } from 'class-validator';
import { WorkflowStatus } from '@modules/workflow/types';

export class UpdateWorkflowStatusDto {
  @IsEnum(WorkflowStatus)
  status: WorkflowStatus;
}

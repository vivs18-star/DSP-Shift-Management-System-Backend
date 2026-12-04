import { IsString } from 'class-validator';

export class GetWorkflowVariablesQueryDto {
  @IsString()
  targetObject: string;
}

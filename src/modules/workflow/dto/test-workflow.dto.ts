import { IsObject, IsOptional } from 'class-validator';

/** Manual test run payload — mirrors runtime trigger context shape */
export class TestWorkflowDto {
  @IsOptional()
  @IsObject()
  visit?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  user?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  patient?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  careCoordinator?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  group?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;
}

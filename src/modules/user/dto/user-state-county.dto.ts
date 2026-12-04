import { IsArray, IsNotEmpty, IsString } from 'class-validator';

export class UserStateCountyDto {
  @IsString()
  @IsNotEmpty()
  state: string;

  @IsArray()
  @IsString({ each: true })
  counties: string[];
}

export type UserStateCounty = {
  state: string;
  counties: string[];
};

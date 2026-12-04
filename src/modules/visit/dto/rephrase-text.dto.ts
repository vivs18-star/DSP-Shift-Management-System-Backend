import { IsNotEmpty, IsString } from 'class-validator';

export class RephraseTextDto {
  @IsString()
  @IsNotEmpty()
  text: string;
}

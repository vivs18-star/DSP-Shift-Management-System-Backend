import { IsNotEmpty, IsString } from 'class-validator';

export class BlurBlankDetectDto {
  @IsString()
  @IsNotEmpty()
  image_base64: string;
}

import { IsNotEmpty, IsString } from 'class-validator';

export class AddAnnouncementCommentDto {
  @IsString()
  @IsNotEmpty()
  body: string;
}

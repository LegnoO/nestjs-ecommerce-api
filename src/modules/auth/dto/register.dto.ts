import { IsEmail, IsString, MinLength, MaxLength, Matches, IsOptional, IsNotEmpty } from 'class-validator';
import { Transform } from 'class-transformer';
import { lowerCaseTransformer, trimTransformer } from '../../../common/transformers/string.transformer';
import { PASSWORD_REGEX } from '../../../common/constants/regex.constant';

export class RegisterDto {
  @IsEmail({}, { message: 'Invalid email address' })
  @IsString()
  @IsNotEmpty()
  @Transform(lowerCaseTransformer)
  email!: string;

  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters' })
  @MaxLength(64)
  @Matches(PASSWORD_REGEX, {
    message: 'Password must contain uppercase, lowercase and a number',
  })
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(trimTransformer)
  name?: string;
}

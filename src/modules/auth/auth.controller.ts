import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiBody } from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import {
  AuthThrottlerGuard,
  CiQaLoginThrottleExempt,
} from '@common/guards/auth-throttler.guard';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { AuthService } from './auth.service';
import { LoginUserResponse } from './auth.type';
import {
  ChangePasswordDto,
  ChangeOwnPasswordDto,
  ForgotPasswordDto,
  RefreshTokenDto,
  ResetPasswordDto,
  ValidateTokenDto,
  VerifyCodeDto,
  VerifyLoginOtpDto,
  LoginDto,
  LogoutDto,
} from './dto/index.dto';
import { UserService } from '@modules/user/user.service';

@ApiTags('Auth')
@Controller('auth')
@UseGuards(AuthThrottlerGuard)
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly userService: UserService,
  ) {}

  // @Post('register')
  // register(@Body() createUserDto: CreateUserDto) {
  //   return this.authService.register(createUserDto);
  // }

  @ApiOperation({ summary: 'Login user with email and password' })
  @ApiBody({ type: LoginDto })
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  // CI/QA accounts skip this limit on the testing environment only (#1258).
  @CiQaLoginThrottleExempt()
  @UseGuards(AuthGuard('local'))
  @Post('login')
  login(@Req() req: Request) {
    const user = req.user as LoginUserResponse;
    const { orgId, ...userInfo } = user;
    return this.authService.login(userInfo, orgId);
  }

  @ApiOperation({ summary: 'Refresh JWT authentication token' })
  @Post('refresh-token')
  refreshToken(@Body() refreshTokenDto: RefreshTokenDto) {
    return this.authService.refreshToken(refreshTokenDto.refreshToken);
  }

  @ApiOperation({ summary: 'Request password reset email' })
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @ApiOperation({ summary: 'Validate a password reset token' })
  @Get('validate-token')
  validateToken(@Query() query: ValidateTokenDto) {
    return this.authService.validateToken(query.token);
  }

  @ApiOperation({ summary: 'Verify OTP code' })
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('verify-otp')
  verifyCode(@Body() dto: VerifyCodeDto) {
    const { email, otp } = dto;

    if (!email || !otp) {
      throw new BadRequestException('Invalid parameters');
    }

    return this.authService.validateVerificationCode(email, otp);
  }

  @ApiOperation({ summary: 'Verify login OTP code' })
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('verify-login-otp')
  verifyLoginOtp(@Body() dto: VerifyLoginOtpDto) {
    return this.authService.verifyLoginOtp(dto.challengeId, dto.otp);
  }

  @ApiOperation({ summary: 'Reset user password' })
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('reset-password')
  resetPassword(@Body() data: ResetPasswordDto) {
    return this.authService.resetPassword(data);
  }

  @Get('validate-invite-token')
  validateInviteToken(@Query('token') token: string) {
    return this.authService.validateInviteToken(token);
  }

  @Post('set-password')
  setPassword(@Body() data: ResetPasswordDto) {
    return this.authService.setPassword(data);
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Log out: revoke this session so its refresh token and offline cache key stop working',
  })
  @UseGuards(JwtAuthGuard)
  @Post('logout')
  logout(@User() user: AuthTokenPayload, @Body() dto: LogoutDto) {
    return this.authService.logout(user, dto?.refreshToken);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current user permissions (fresh from DB)' })
  @UseGuards(JwtAuthGuard)
  @Get('me/permissions')
  getMyPermissions(@User() user: AuthTokenPayload) {
    return this.authService.getMyPermissions(user);
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Change password when required on login',
  })
  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  changePassword(
    @User() user: AuthTokenPayload,
    @Body() dto: ChangePasswordDto,
  ) {
    if (!user.id) {
      throw new BadRequestException('Invalid session');
    }
    return this.authService.changePassword(
      user.id,
      dto.new_password,
      user.org_id,
      user.login_key,
    );
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Change current user password',
  })
  @UseGuards(JwtAuthGuard)
  @Post('me/change-password')
  changeOwnPassword(
    @User() user: AuthTokenPayload,
    @Body() dto: ChangeOwnPasswordDto,
  ) {
    if (!user.id) {
      throw new BadRequestException('Invalid session');
    }
    return this.authService.changeOwnPassword(
      user.id,
      dto.current_password,
      dto.new_password,
      user.org_id,
      user.login_key,
    );
  }
}

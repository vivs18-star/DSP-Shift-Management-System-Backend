import './instrument';
import { json, urlencoded } from 'express';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';
import { resolveStorageDriver } from '@shared/storage';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { AppLogger } from '@common/logger/app.logger';
import { ResponseInterceptor } from '@common/interceptors/response.interceptor';
import { AppVersionInterceptor } from '@common/interceptors/app-version.interceptor';
import { AllExceptionFilter } from '@common/filters/all-exceptions.filter';
import { describeSchedulerOwnership } from '@common/utils/scheduler-owner.util';
import { buildCorsOptions } from './config/cors.config';
import {
  SWAGGER_PATH,
  resolveSwaggerAccess,
  swaggerBasicAuth,
} from './config/swagger-access.config';
import { assertSecretKeyIsStrong } from './config/secret-key.config';
import helmet from 'helmet';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';

async function bootstrap() {
  try {
    // MED-SEC-07: refuse to boot with a missing, short, or default SECRET_KEY.
    assertSecretKeyIsStrong();

    const app = await NestFactory.create<NestExpressApplication>(AppModule, {
      bufferLogs: true,
      bodyParser: false,
    });
    // Speech recognize sends ~6s WEBM as base64 JSON (over Express's 100kb default).
    app.use(json({ limit: '2mb' }));
    app.use(urlencoded({ extended: true, limit: '2mb' }));

    // Security Headers — allow SPA (different origin/port) to embed `/uploads/*` in <img>.
    // Default CORP `same-origin` blocks that while direct navigation to the file URL still works.
    app.use(
      helmet({
        crossOriginResourcePolicy: { policy: 'cross-origin' },
      }),
    );

    // MED-SEC-03: explicit origin allowlist (fails startup in production when
    // FRONTEND_BASE_URL is empty), the native WebView origins plus any extra
    // MOBILE_APP_ORIGINS, localhost only outside production, and the exact
    // request headers the apps send. See src/config/cors.config.ts.
    app.enableCors(buildCorsOptions());

    // Legacy disk uploads only — S3 objects are served via signed URLs / API streams.
    if (resolveStorageDriver() === 'disk') {
      app.useStaticAssets(join(__dirname, '..', 'uploads'), {
        prefix: '/uploads',
        setHeaders: (res) => {
          res.setHeader('Access-Control-Allow-Origin', '*');
        },
      });
    }

    // Create Logger
    const logger = app.get(AppLogger);
    app.useLogger(logger);

    // Global Validation
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true, // Remove unwanted fields
        forbidNonWhitelisted: true, // Throw error if unknown fields sent
        transform: true, // Auto-transform types
      }),
    );

    // Global Prefix all api starting with /api
    app.setGlobalPrefix('api');

    // Global Interceptors & Filters (response, exception)
    app.useGlobalInterceptors(
      new AppVersionInterceptor(),
      new ResponseInterceptor(),
    );
    app.useGlobalFilters(new AllExceptionFilter(logger));

    const port = process.env.PORT ?? 3000;
    const host = process.env.HOST ?? '0.0.0.0';

    // Swagger configuration — servers use current API CloudFront hosts
    // (frontend apps live on testing/staging/unitydsp.org|com; API has no custom domain).
    const swaggerServers: Array<{ url: string; description: string }> = [
      {
        url: 'https://d3s6f1kpzg8u4o.cloudfront.net',
        description: 'Testing (testing.unitydsp.org / testing.unitydsp.com)',
      },
      {
        url: 'https://d1yd32939ptc62.cloudfront.net',
        description: 'Staging (staging.unitydsp.org / staging.unitydsp.com)',
      },
      {
        url: 'https://dbvaf7lu0v36y.cloudfront.net',
        description: 'Production (unitydsp.com / unitydsp.org)',
      },
      {
        url: `http://localhost:${port}`,
        description: 'Local development',
      },
    ];

    // Prefer the current deploy target first so "Try it out" hits this environment.
    const branchName = (process.env.BRANCH_NAME ?? '').toLowerCase();
    const preferredDescription =
      branchName === 'testing'
        ? 'Testing'
        : branchName === 'staging'
          ? 'Staging'
          : branchName === 'development-aws' || branchName === 'main'
            ? 'main'
            : null;
    if (preferredDescription) {
      const preferredIndex = swaggerServers.findIndex((server) =>
        server.description.startsWith(preferredDescription),
      );
      if (preferredIndex > 0) {
        const [preferred] = swaggerServers.splice(preferredIndex, 1);
        swaggerServers.unshift(preferred);
      }
    }

    // MED-SEC-04: open in local development only; in production mounted only
    // behind basic auth (SWAGGER_USER / SWAGGER_PASSWORD), otherwise not at all.
    const swaggerAccess = resolveSwaggerAccess();
    if (swaggerAccess.mode !== 'disabled') {
      if (swaggerAccess.mode === 'basic-auth') {
        app.use(swaggerBasicAuth(swaggerAccess.user, swaggerAccess.password));
      }
      const swaggerBuilder = new DocumentBuilder()
        .setTitle('RiverGrand API')
        .setDescription('The RiverGrand API documentation')
        .setVersion('1.0')
        .addBearerAuth();
      for (const server of swaggerServers) {
        swaggerBuilder.addServer(server.url, server.description);
      }
      const config = swaggerBuilder.build();
      const documentFactory = (): OpenAPIObject =>
        SwaggerModule.createDocument(app, config);
      SwaggerModule.setup(SWAGGER_PATH, app, documentFactory);
    }
    logger.log(`Swagger: ${swaggerAccess.mode}`);

    await app.listen(port, host, () => {
      logger.log(`🚀 Server is running at http://${host}:${port}`);
      logger.log(describeSchedulerOwnership());
    });
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

void bootstrap();

import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { successResponse } from '@common/utils';
import type { AuthTokenPayload } from '@common/types';
import { DeveloperApplication } from './entities/developer-application.entity';
import { DeveloperApplicationCredential } from './entities/developer-application-credential.entity';
import { CreateDeveloperApplicationDto } from './dto/developer-application.dto';
import {
  DEVELOPER_APPLICATION_PRODUCT,
  DeveloperApplicationStatus,
  DeveloperCredentialEnvironment,
  DeveloperCredentialRevokedReason,
  DeveloperCredentialStatus,
  SANDBOX_MACHINE_TOKEN_TTL_SECONDS,
  SANDBOX_MACHINE_TOKEN_TYP,
  SANDBOX_TOKEN_AUDIENCE,
  type SandboxMachineTokenPayload,
  type SandboxPrincipal,
} from './developer-applications.constants';
import {
  generateSandboxApiKey,
  maskSandboxKeyPrefix,
  parseSandboxApiKey,
  sandboxApiKeyMatchesHash,
} from './sandbox-api-key.util';

export type DeveloperActor = { id: string; orgId: string };

const INVALID_CREDENTIAL_MESSAGE = 'Invalid or revoked Sandbox credential';
const PG_UNIQUE_VIOLATION = '23505';

export const toCredentialView = (
  credential: DeveloperApplicationCredential,
) => ({
  id: credential.id,
  environment: credential.environment,
  keyPrefix: credential.keyPrefix,
  maskedKey: maskSandboxKeyPrefix(credential.keyPrefix),
  status: credential.status,
  revokedReason: credential.revokedReason ?? null,
  revokedAt: credential.revokedAt ?? null,
  lastUsedAt: credential.lastUsedAt ?? null,
  createdAt: credential.createdAt,
  updatedAt: credential.updatedAt,
});

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: string }).code === PG_UNIQUE_VIOLATION;

@Injectable()
export class DeveloperApplicationsService {
  constructor(
    @InjectRepository(DeveloperApplication)
    private readonly applicationRepo: Repository<DeveloperApplication>,
    @InjectRepository(DeveloperApplicationCredential)
    private readonly credentialRepo: Repository<DeveloperApplicationCredential>,
    private readonly jwtService: JwtService,
  ) {}

  actorFromUser(user: Partial<AuthTokenPayload> | undefined): DeveloperActor {
    if (!user?.id || !user.org_id) {
      throw new ForbiddenException('Organization context is required');
    }
    return { id: user.id, orgId: user.org_id };
  }

  // ---------- Applications ----------

  async listApplications(actor: DeveloperActor) {
    const applications = await this.applicationRepo.find({
      where: { orgId: actor.orgId },
      order: { createdAt: 'DESC' },
    });
    const active =
      applications.length === 0
        ? []
        : await this.credentialRepo.find({
            where: applications.map((app) => ({
              applicationId: app.id,
              status: DeveloperCredentialStatus.ACTIVE,
            })),
          });
    const activeByApp = new Map(active.map((c) => [c.applicationId, c]));
    return successResponse(
      applications.map((app) =>
        this.toApplicationView(app, activeByApp.get(app.id) ?? null),
      ),
      'Developer applications fetched',
    );
  }

  async createApplication(
    actor: DeveloperActor,
    dto: CreateDeveloperApplicationDto,
  ) {
    const application = await this.applicationRepo.save(
      this.applicationRepo.create({
        orgId: actor.orgId,
        name: dto.name,
        description: dto.description ?? null,
        product: DEVELOPER_APPLICATION_PRODUCT,
        status: DeveloperApplicationStatus.ACTIVE,
        createdBy: actor.id,
        updatedBy: actor.id,
      }),
    );
    return successResponse(
      this.toApplicationView(application, null),
      'Developer application created',
    );
  }

  async getApplication(actor: DeveloperActor, applicationId: string) {
    const application = await this.findOwnedApplication(actor, applicationId);
    const credentials = await this.credentialRepo.find({
      where: { applicationId: application.id },
      order: { createdAt: 'DESC' },
    });
    const active =
      credentials.find((c) => c.status === DeveloperCredentialStatus.ACTIVE) ??
      null;
    return successResponse(
      {
        ...this.toApplicationView(application, active),
        credentials: credentials.map(toCredentialView),
      },
      'Developer application fetched',
    );
  }

  // ---------- Sandbox credentials ----------

  async issueSandboxCredential(actor: DeveloperActor, applicationId: string) {
    const application = await this.findOwnedApplication(actor, applicationId);
    this.assertApplicationActive(application);
    const existing = await this.findActiveSandboxCredential(
      this.credentialRepo,
      application.id,
    );
    if (existing) {
      throw new ConflictException(
        'This application already has an active Sandbox credential. Rotate or revoke it first.',
      );
    }
    try {
      const { credential, apiKey } = await this.insertSandboxCredential(
        this.credentialRepo,
        application,
        actor,
      );
      return successResponse(
        this.toIssuedView(application, credential, apiKey),
        'Sandbox credential issued. Store the API key now; it will not be shown again.',
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'This application already has an active Sandbox credential.',
        );
      }
      throw error;
    }
  }

  /** Rotation revokes the old secret immediately (no grace period). */
  async rotateSandboxCredential(actor: DeveloperActor, applicationId: string) {
    const application = await this.findOwnedApplication(actor, applicationId);
    this.assertApplicationActive(application);
    const manager = this.credentialRepo.manager;
    const { credential, apiKey } = await manager.transaction(
      (tx: EntityManager) =>
        this.rotateWithin(
          tx.getRepository(DeveloperApplicationCredential),
          application,
          actor,
        ),
    );
    return successResponse(
      this.toIssuedView(application, credential, apiKey),
      'Sandbox credential rotated. The previous key no longer works. Store the new API key now; it will not be shown again.',
    );
  }

  async revokeSandboxCredential(actor: DeveloperActor, applicationId: string) {
    const application = await this.findOwnedApplication(actor, applicationId);
    const current = await this.findActiveSandboxCredential(
      this.credentialRepo,
      application.id,
    );
    if (!current) {
      throw new NotFoundException('No active Sandbox credential to revoke');
    }
    const revoked = await this.markRevoked(
      this.credentialRepo,
      current,
      actor,
      DeveloperCredentialRevokedReason.REVOKED,
    );
    return successResponse(
      toCredentialView(revoked),
      'Sandbox credential revoked',
    );
  }

  // ---------- Authentication ----------

  /** Resolves a raw Sandbox API key to its principal, or null when it must not authenticate. */
  async authenticateApiKey(
    apiKey: string | null | undefined,
  ): Promise<SandboxPrincipal | null> {
    const parsed = parseSandboxApiKey(apiKey);
    if (!parsed || !apiKey) return null;
    const credential = await this.credentialRepo.findOne({
      where: { keyPrefix: parsed.keyPrefix },
      relations: { application: true },
    });
    if (
      !credential ||
      !sandboxApiKeyMatchesHash(apiKey, credential.secretHash) ||
      !this.isUsableCredential(credential)
    ) {
      return null;
    }
    await this.touchLastUsed(credential.id);
    return this.toPrincipal(credential, 'api_key');
  }

  /** Exchanges a Sandbox API key for a short-lived machine access token. */
  async issueMachineToken(apiKey: string) {
    const principal = await this.authenticateApiKey(apiKey);
    if (!principal) {
      throw new UnauthorizedException(INVALID_CREDENTIAL_MESSAGE);
    }
    const payload: SandboxMachineTokenPayload = {
      typ: SANDBOX_MACHINE_TOKEN_TYP,
      cid: principal.credentialId,
      app: principal.applicationId,
      org: principal.orgId,
      product: principal.product,
      env: principal.environment,
    };
    const accessToken = this.jwtService.sign(payload, {
      audience: SANDBOX_TOKEN_AUDIENCE,
      subject: principal.applicationId,
      expiresIn: SANDBOX_MACHINE_TOKEN_TTL_SECONDS,
    });
    return successResponse(
      {
        accessToken,
        tokenType: 'Bearer',
        expiresIn: SANDBOX_MACHINE_TOKEN_TTL_SECONDS,
        environment: principal.environment,
        applicationId: principal.applicationId,
        orgId: principal.orgId,
      },
      'Sandbox access token issued',
    );
  }

  /**
   * Verifies a machine access token and re-checks the credential it came from,
   * so revoking or rotating a key also stops its outstanding tokens.
   */
  async authenticateMachineToken(
    token: string | null | undefined,
  ): Promise<SandboxPrincipal | null> {
    if (!token) return null;
    let payload: SandboxMachineTokenPayload;
    try {
      payload = this.jwtService.verify<SandboxMachineTokenPayload>(token, {
        audience: SANDBOX_TOKEN_AUDIENCE,
      });
    } catch {
      return null;
    }
    if (
      payload?.typ !== SANDBOX_MACHINE_TOKEN_TYP ||
      payload.env !== DeveloperCredentialEnvironment.SANDBOX ||
      !payload.cid ||
      !payload.app ||
      !payload.org
    ) {
      return null;
    }
    const credential = await this.credentialRepo.findOne({
      where: { id: payload.cid },
      relations: { application: true },
    });
    if (
      !credential ||
      !this.isUsableCredential(credential) ||
      credential.applicationId !== payload.app ||
      credential.orgId !== payload.org
    ) {
      return null;
    }
    return this.toPrincipal(credential, 'machine_token');
  }

  // ---------- Helpers ----------

  private async rotateWithin(
    repo: Repository<DeveloperApplicationCredential>,
    application: DeveloperApplication,
    actor: DeveloperActor,
  ) {
    const current = await this.findActiveSandboxCredential(
      repo,
      application.id,
    );
    if (!current) {
      throw new NotFoundException(
        'No active Sandbox credential to rotate. Issue one first.',
      );
    }
    await this.markRevoked(
      repo,
      current,
      actor,
      DeveloperCredentialRevokedReason.ROTATED,
    );
    return this.insertSandboxCredential(repo, application, actor);
  }

  private async findOwnedApplication(
    actor: DeveloperActor,
    applicationId: string,
  ): Promise<DeveloperApplication> {
    const application = await this.applicationRepo.findOne({
      where: { id: applicationId, orgId: actor.orgId },
    });
    if (!application) {
      throw new NotFoundException('Developer application not found');
    }
    return application;
  }

  private assertApplicationActive(application: DeveloperApplication) {
    if (application.status !== DeveloperApplicationStatus.ACTIVE) {
      throw new ForbiddenException('Developer application is not active');
    }
  }

  private findActiveSandboxCredential(
    repo: Repository<DeveloperApplicationCredential>,
    applicationId: string,
  ) {
    return repo.findOne({
      where: {
        applicationId,
        environment: DeveloperCredentialEnvironment.SANDBOX,
        status: DeveloperCredentialStatus.ACTIVE,
      },
    });
  }

  private async insertSandboxCredential(
    repo: Repository<DeveloperApplicationCredential>,
    application: DeveloperApplication,
    actor: DeveloperActor,
  ) {
    const generated = generateSandboxApiKey();
    const credential = await repo.save(
      repo.create({
        applicationId: application.id,
        orgId: application.orgId,
        environment: DeveloperCredentialEnvironment.SANDBOX,
        keyPrefix: generated.keyPrefix,
        secretHash: generated.secretHash,
        status: DeveloperCredentialStatus.ACTIVE,
        revokedReason: null,
        revokedAt: null,
        revokedBy: null,
        lastUsedAt: null,
        createdBy: actor.id,
      }),
    );
    return { credential, apiKey: generated.apiKey };
  }

  private async markRevoked(
    repo: Repository<DeveloperApplicationCredential>,
    credential: DeveloperApplicationCredential,
    actor: DeveloperActor,
    reason: DeveloperCredentialRevokedReason,
  ): Promise<DeveloperApplicationCredential> {
    const revokedAt = new Date();
    await repo.update(
      { id: credential.id },
      {
        status: DeveloperCredentialStatus.REVOKED,
        revokedReason: reason,
        revokedAt,
        revokedBy: actor.id,
      },
    );
    return {
      ...credential,
      status: DeveloperCredentialStatus.REVOKED,
      revokedReason: reason,
      revokedAt,
      revokedBy: actor.id,
    };
  }

  private isUsableCredential(
    credential: DeveloperApplicationCredential,
  ): boolean {
    const application = credential.application;
    return (
      credential.status === DeveloperCredentialStatus.ACTIVE &&
      credential.environment === DeveloperCredentialEnvironment.SANDBOX &&
      !!application &&
      application.status === DeveloperApplicationStatus.ACTIVE &&
      application.orgId === credential.orgId
    );
  }

  private async touchLastUsed(credentialId: string) {
    try {
      await this.credentialRepo.update(
        { id: credentialId },
        { lastUsedAt: new Date() },
      );
    } catch {
      // Usage timestamp is best effort; never fail authentication on it.
    }
  }

  private toPrincipal(
    credential: DeveloperApplicationCredential,
    authMethod: SandboxPrincipal['authMethod'],
  ): SandboxPrincipal {
    return {
      applicationId: credential.applicationId,
      orgId: credential.application.orgId,
      product: credential.application.product,
      environment: credential.environment,
      credentialId: credential.id,
      authMethod,
    };
  }

  private toApplicationView(
    application: DeveloperApplication,
    activeSandboxCredential: DeveloperApplicationCredential | null,
  ) {
    return {
      id: application.id,
      name: application.name,
      description: application.description ?? null,
      orgId: application.orgId,
      product: application.product,
      status: application.status,
      createdBy: application.createdBy ?? null,
      createdAt: application.createdAt,
      updatedAt: application.updatedAt,
      sandboxCredential: activeSandboxCredential
        ? toCredentialView(activeSandboxCredential)
        : null,
    };
  }

  private toIssuedView(
    application: DeveloperApplication,
    credential: DeveloperApplicationCredential,
    apiKey: string,
  ) {
    return {
      applicationId: application.id,
      orgId: application.orgId,
      credential: toCredentialView(credential),
      /** Shown exactly once. Only its SHA-256 hash is stored. */
      apiKey,
    };
  }
}

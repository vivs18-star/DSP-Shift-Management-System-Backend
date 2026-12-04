import { ConflictException, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import { DeveloperApplicationsService } from './developer-applications.service';
import { DeveloperApplicationCredential } from './entities/developer-application-credential.entity';
import {
  DeveloperApplicationStatus,
  DeveloperCredentialStatus,
  SANDBOX_API_KEY_PREFIX,
} from './developer-applications.constants';
import { hashSandboxApiKey, parseSandboxApiKey } from './sandbox-api-key.util';

type Row = Record<string, any>;

/** Reads the `data` payload of a successResponse without relying on its inferred type. */
const unwrap = async (result: Promise<{ data: unknown }>): Promise<any> =>
  (await result).data;

const matches = (row: Row, where: Row) =>
  Object.entries(where).every(([key, value]) => row[key] === value);

/** Minimal in-memory stand-in for a TypeORM repository. */
class FakeRepo {
  rows: Row[] = [];
  relations: Record<string, () => FakeRepo> = {};
  manager = {
    transaction: <R>(
      fn: (manager: { getRepository: () => FakeRepo }) => Promise<R>,
    ): Promise<R> => fn({ getRepository: () => this }),
  };

  create(data: Row): Row {
    return { ...data };
  }

  save(entity: Row): Promise<Row> {
    const now = new Date();
    const existing = entity.id
      ? this.rows.find((row) => row.id === entity.id)
      : undefined;
    if (existing) {
      Object.assign(existing, entity, { updatedAt: now });
      return Promise.resolve({ ...existing });
    }
    const row: Row = {
      ...entity,
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    this.rows.push(row);
    return Promise.resolve({ ...row });
  }

  private hydrate(row: Row, relations?: Row): Row {
    const copy: Row = { ...row };
    for (const name of Object.keys(relations ?? {})) {
      const target = this.relations[name]?.();
      copy[name] = target?.rows.find((r) => r.id === row[`${name}Id`]);
    }
    return copy;
  }

  find(options: { where?: Row | Row[]; relations?: Row } = {}) {
    const wheres = Array.isArray(options.where)
      ? options.where
      : [options.where ?? {}];
    return Promise.resolve(
      this.rows
        .filter((row) => wheres.some((where) => matches(row, where)))
        .map((row) => this.hydrate(row, options.relations)),
    );
  }

  findOne(options: { where: Row; relations?: Row }) {
    const row = this.rows.find((r) => matches(r, options.where));
    return Promise.resolve(row ? this.hydrate(row, options.relations) : null);
  }

  update(where: Row, patch: Row) {
    const hits = this.rows.filter((row) => matches(row, where));
    hits.forEach((row) => Object.assign(row, patch));
    return Promise.resolve({ affected: hits.length });
  }
}

describe('DeveloperApplicationsService', () => {
  const orgA = { id: randomUUID(), orgId: randomUUID() };
  const orgB = { id: randomUUID(), orgId: randomUUID() };
  let appRepo: FakeRepo;
  let credRepo: FakeRepo;
  let jwtService: JwtService;
  let service: DeveloperApplicationsService;

  beforeEach(() => {
    appRepo = new FakeRepo();
    credRepo = new FakeRepo();
    credRepo.relations.application = () => appRepo;
    jwtService = new JwtService({ secret: 'test-secret' });
    service = new DeveloperApplicationsService(
      appRepo as unknown as never,
      credRepo as unknown as never,
      jwtService,
    );
  });

  const createApp = (actor = orgA) =>
    unwrap(service.createApplication(actor, { name: 'Integration' }));

  it('creates a RiverGrand application bound to the caller org', async () => {
    const app = await createApp();
    expect(app.orgId).toBe(orgA.orgId);
    expect(app.product).toBe('rivergrand');
    expect(app.status).toBe(DeveloperApplicationStatus.ACTIVE);
    expect(app.sandboxCredential).toBeNull();
    expect(appRepo.rows[0].createdBy).toBe(orgA.id);
  });

  it('issues a Sandbox key once and stores only its hash', async () => {
    const app = await createApp();
    const issued = await unwrap(service.issueSandboxCredential(orgA, app.id));

    expect(issued.apiKey.startsWith(SANDBOX_API_KEY_PREFIX)).toBe(true);
    expect(issued.orgId).toBe(orgA.orgId);
    const stored = credRepo.rows[0] as DeveloperApplicationCredential;
    expect(stored.orgId).toBe(orgA.orgId);
    expect(stored.secretHash).toBe(hashSandboxApiKey(issued.apiKey));
    expect(JSON.stringify(stored)).not.toContain(issued.apiKey);
    expect(stored.keyPrefix).toBe(
      parseSandboxApiKey(issued.apiKey)?.keyPrefix,
    );

    const principal = await service.authenticateApiKey(issued.apiKey);
    expect(principal).toMatchObject({
      applicationId: app.id,
      orgId: orgA.orgId,
      product: 'rivergrand',
      environment: 'sandbox',
      authMethod: 'api_key',
    });
  });

  it('never returns the secret from list or detail', async () => {
    const app = await createApp();
    const issued = await unwrap(service.issueSandboxCredential(orgA, app.id));

    const list = JSON.stringify(await unwrap(service.listApplications(orgA)));
    const detail = JSON.stringify(
      await unwrap(service.getApplication(orgA, app.id)),
    );
    for (const body of [list, detail]) {
      expect(body).not.toContain(issued.apiKey);
      expect(body).not.toContain(credRepo.rows[0].secretHash);
      expect(body).not.toContain('secretHash');
      expect(body).toContain(issued.credential.keyPrefix);
    }
  });

  it('rejects a second active Sandbox credential', async () => {
    const app = await createApp();
    await service.issueSandboxCredential(orgA, app.id);
    await expect(
      service.issueSandboxCredential(orgA, app.id),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('scopes applications and credentials to the caller org', async () => {
    const app = await createApp(orgA);
    await expect(service.getApplication(orgB, app.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.issueSandboxCredential(orgB, app.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await unwrap(service.listApplications(orgB))).toHaveLength(0);
  });

  it('rotation invalidates the old key and its machine tokens', async () => {
    const app = await createApp();
    const first = await unwrap(service.issueSandboxCredential(orgA, app.id));
    const { accessToken: oldToken } = await unwrap(
      service.issueMachineToken(first.apiKey),
    );
    expect(await service.authenticateMachineToken(oldToken)).toMatchObject({
      applicationId: app.id,
      orgId: orgA.orgId,
      authMethod: 'machine_token',
    });

    const rotated = await unwrap(service.rotateSandboxCredential(orgA, app.id));

    expect(rotated.apiKey).not.toBe(first.apiKey);
    expect(await service.authenticateApiKey(first.apiKey)).toBeNull();
    expect(await service.authenticateMachineToken(oldToken)).toBeNull();
    expect(await service.authenticateApiKey(rotated.apiKey)).not.toBeNull();
    expect(
      credRepo.rows.filter(
        (row) => row.status === DeveloperCredentialStatus.ACTIVE,
      ),
    ).toHaveLength(1);
  });

  it('revoked keys and their tokens cannot authenticate', async () => {
    const app = await createApp();
    const issued = await unwrap(service.issueSandboxCredential(orgA, app.id));
    const { accessToken } = await unwrap(
      service.issueMachineToken(issued.apiKey),
    );

    await service.revokeSandboxCredential(orgA, app.id);

    expect(await service.authenticateApiKey(issued.apiKey)).toBeNull();
    expect(await service.authenticateMachineToken(accessToken)).toBeNull();
    await expect(service.issueMachineToken(issued.apiKey)).rejects.toThrow(
      'Invalid or revoked Sandbox credential',
    );
  });

  it('rejects tampered keys and user session tokens', async () => {
    const app = await createApp();
    const issued = await unwrap(service.issueSandboxCredential(orgA, app.id));
    const apiKey: string = issued.apiKey;
    const tampered = apiKey.slice(0, -1) + (apiKey.endsWith('0') ? '1' : '0');

    expect(await service.authenticateApiKey(tampered)).toBeNull();
    expect(await service.authenticateApiKey('not-a-key')).toBeNull();

    const userToken = jwtService.sign({ id: orgA.id, org_id: orgA.orgId });
    expect(await service.authenticateMachineToken(userToken)).toBeNull();
  });
});

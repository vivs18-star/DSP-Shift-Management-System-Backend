import 'dotenv/config';
import { DataSource, DataSourceOptions } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { Entities } from './entities';
import { IDbOptions } from '@common/types';
import { parseInt } from '@common/utils';
import { resolveDbSsl } from './db-ssl.config';
import {
  DB_CONNECTION_TIMEOUT_MILLIS,
  DB_IDLE_TIMEOUT_MILLIS,
  resolveDbPoolSize,
} from './db-pool.config';

const DB_PORT = 5432;
const MAX_POOL_SIZE = resolveDbPoolSize();
const CONNECTION_TIMEOUT_MILLIS = DB_CONNECTION_TIMEOUT_MILLIS;
const IDLE_TIMEOUT_MILLIS = DB_IDLE_TIMEOUT_MILLIS;

export const generateDataSourceOptions = (
  options?: IDbOptions,
): DataSourceOptions => {
  const dataSource: DataSourceOptions = {
    type: 'postgres',
    host: options?.host ?? process.env?.DB_HOST ?? 'localhost',
    port: parseInt(options?.port ?? process.env?.DB_PORT) ?? DB_PORT,
    username: options?.username ?? process.env?.DB_USER ?? 'postgres',
    password: options?.password ?? process.env?.DB_PASSWORD ?? 'postgres',
    database: options?.name ?? process.env?.DB_NAME ?? 'users_db',
    synchronize: false,
    namingStrategy: new SnakeNamingStrategy(),
    logging: process.env.DB_LOGGING === 'true',
    migrationsRun: false,
    entities: [...Entities],
    migrations: [__dirname + '/../../database/migrations/*{.ts,.js}'],
    extra: {
      max: MAX_POOL_SIZE,
      connectionTimeoutMillis: CONNECTION_TIMEOUT_MILLIS,
      idleTimeoutMillis: IDLE_TIMEOUT_MILLIS,
    },
    ssl: resolveDbSsl(),
  };
  return dataSource;
};

const AppDataSource = new DataSource(generateDataSourceOptions());
export default AppDataSource;

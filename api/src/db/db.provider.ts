import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { pool } from 'src/config/db';

@Injectable()
export class DbProvider implements OnModuleDestroy {
  private readonly logger = new Logger(DbProvider.name);
  private readonly pool: Pool;
  readonly db: NodePgDatabase;

  constructor(private readonly configService: ConfigService) {
    this.pool = pool;

    this.pool.on('error', (err) => {
      this.logger.error(`Database pool error: ${err.message}`);
    });

    this.db = drizzle(this.pool);
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}

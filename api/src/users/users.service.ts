import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { eq, and, isNull } from 'drizzle-orm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { type Cache } from 'cache-manager';
import { DbProvider } from 'src/db/db.provider';
import { Collection, Link, RefreshToken, User } from 'src/db/schema';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { DEFAULT_COLLECTION } from 'src/collections/constants';
import {
  deleteCacheByPrefix,
  safeCacheDel,
} from 'src/common/utils/cache.utils';
import { DASHBOARD_CACHE_KEY } from 'src/dashboard/dashboard.cache';
import { LINK_LIST_CACHE_KEY_PREFIX } from 'src/links/links.cache';
import { COLLECTION_LIST_PREFIX } from 'src/collections/collection.cache';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);
  constructor(
    private readonly dbProvider: DbProvider,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
  ) {}

  async findByEmail(email: string) {
    const [user] = await this.dbProvider.db
      .select()
      .from(User)
      .where(and(eq(User.email, email), isNull(User.deleted_at)))
      .limit(1);

    return user !== undefined ? this.mapUser(user) : null;
  }

  async findById(id: string) {
    const [user] = await this.dbProvider.db
      .select()
      .from(User)
      .where(and(eq(User.id, id), isNull(User.deleted_at)))
      .limit(1);

    return user !== undefined ? this.mapUser(user) : null;
  }

  async findByEmailWithPassword(email: string) {
    const [user] = await this.dbProvider.db
      .select()
      .from(User)
      .where(and(eq(User.email, email), isNull(User.deleted_at)))
      .limit(1);

    return user ?? null;
  }

  async create(input: CreateUserDto) {
    return this.dbProvider.db.transaction(async (t) => {
      const [user] = await t.insert(User).values(input).returning();

      await t.insert(Collection).values({
        user_id: user.id,
        name: DEFAULT_COLLECTION.name,
        icon: DEFAULT_COLLECTION.icon,
        color: DEFAULT_COLLECTION.color,
      });

      return this.mapUser(user);
    });
  }

  async update(id: string, input: UpdateUserDto) {
    const user = await this.findById(id);

    if (!user) {
      this.logger.warn(`Profile update blocked: user not found (id: ${id})`);
      throw new NotFoundException('User not found');
    }

    const hasUpdates = Object.values(input).some(
      (value) => value !== undefined,
    );

    if (!hasUpdates) {
      this.logger.warn(`Profile update no-op: no fields provided (id: ${id})`);
      throw new BadRequestException('At least one field must be provided');
    }

    const [updatedUser] = await this.dbProvider.db
      .update(User)
      .set(input)
      .where(and(eq(User.id, id), isNull(User.deleted_at)))
      .returning();

    if (!updatedUser) {
      this.logger.warn(`Profile update blocked: user not found (id: ${id})`);
      throw new NotFoundException('User not found');
    }

    this.logger.log(`Profile updated (id: ${id})`);
    return this.mapUser(updatedUser);
  }

  /**
   * Permanently removes the account and everything it owns.
   *
   * The order inside the transaction is load-bearing: `tbl_links` references
   * `tbl_collection` (no action) and both reference `tbl_user` (no action),
   * so links have to go first, then collections, then the user row.
   * `tbl_link_metadata` cascades from `tbl_links` and `tbl_refresh_token`
   * cascades from `tbl_user`.
   *
   * Deleting the user row is what frees the email for re-registration — a
   * soft delete left the unique `tbl_user.email` constraint occupied, so the
   * address could never be used again even though the UI promised it would be.
   */
  async deleteAccount(id: string) {
    const user = await this.findById(id);

    if (!user) {
      this.logger.warn(
        `Account delete blocked: user not found or already deleted (id: ${id})`,
      );
      return { deletedLinks: 0, deletedCollections: 0 };
    }

    const { deletedLinks, deletedCollections } =
      await this.dbProvider.db.transaction(async (t) => {
        const removedLinks = await t
          .delete(Link)
          .where(eq(Link.user_id, id))
          .returning({ id: Link.id });

        const removedCollections = await t
          .delete(Collection)
          .where(eq(Collection.user_id, id))
          .returning({ id: Collection.id });

        await t.delete(RefreshToken).where(eq(RefreshToken.user_id, id));

        await t.delete(User).where(eq(User.id, id));

        return {
          deletedLinks: removedLinks.length,
          deletedCollections: removedCollections.length,
        };
      });

    // The cached entries are keyed by user id. If the email is registered
    // again they must not resurface the previous owner's data.
    await this.clearUserCache(id);

    this.logger.log(
      `Account deleted (id: ${id}) with ${deletedLinks} link(s) and ${deletedCollections} collection(s)`,
    );

    return { deletedLinks, deletedCollections };
  }

  private async clearUserCache(userId: string): Promise<void> {
    await Promise.all([
      deleteCacheByPrefix(
        this.cacheManager,
        `link:${userId}:`,
        this.logger,
        'links:single:invalidate',
      ),
      deleteCacheByPrefix(
        this.cacheManager,
        `${LINK_LIST_CACHE_KEY_PREFIX}:${userId}:`,
        this.logger,
        'links:list:invalidate',
      ),
      deleteCacheByPrefix(
        this.cacheManager,
        `collection:${userId}:`,
        this.logger,
        'collections:single:invalidate',
      ),
      deleteCacheByPrefix(
        this.cacheManager,
        `${COLLECTION_LIST_PREFIX}:${userId}:`,
        this.logger,
        'collections:list:invalidate',
      ),
      safeCacheDel(
        this.cacheManager,
        DASHBOARD_CACHE_KEY(userId),
        this.logger,
        'dashboard',
      ),
    ]);
  }

  mapUser(user: typeof User.$inferSelect) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      avatar: user.avatar,
      createdAt: user.created_at,
    };
  }
}

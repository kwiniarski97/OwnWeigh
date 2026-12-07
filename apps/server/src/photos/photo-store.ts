import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import type { OnModuleInit } from '@nestjs/common';

const isEnoent = (e: unknown) => (e as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';

/**
 * Photo files at `DATA_DIR/photos/<ownerId>/<id>.jpg`. Callers pass ids that are already
 * validated (owner ids from the users table, photo ids as UUIDs), so paths can't escape the root.
 */
export class PhotoStore implements OnModuleInit {
  readonly root: string;

  constructor(dataDir: string) {
    this.root = join(dataDir, 'photos');
  }

  async onModuleInit(): Promise<void> {
    await mkdir(this.root, { recursive: true });
  }

  path(ownerId: string, id: string): string {
    return join(this.root, ownerId, `${id}.jpg`);
  }

  /** Writes a temp file in the same directory, then renames it into place: readers never see half a file. */
  async write(ownerId: string, id: string, bytes: Buffer): Promise<void> {
    const dir = join(this.root, ownerId);
    await mkdir(dir, { recursive: true });
    const final = this.path(ownerId, id);
    const tmp = `${final}.tmp-${randomBytes(6).toString('hex')}`;
    try {
      await writeFile(tmp, bytes);
      await rename(tmp, final);
    } catch (e) {
      await rm(tmp, { force: true });
      throw e;
    }
  }

  async read(ownerId: string, id: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(ownerId, id));
    } catch (e) {
      if (isEnoent(e)) return null;
      throw e;
    }
  }

  async remove(ownerId: string, id: string): Promise<void> {
    await rm(this.path(ownerId, id), { force: true });
  }

  async removeOwner(ownerId: string): Promise<void> {
    await rm(join(this.root, ownerId), { recursive: true, force: true });
  }

  /**
   * Keeps only `<ownerId>/<id>.jpg` files whose owner exists and whose record is live.
   * Everything else under the root (temp files, strays, unknown owners) is removed.
   */
  async sweep(
    isLive: (ownerId: string, id: string) => boolean,
    ownerExists: (ownerId: string) => boolean,
  ): Promise<void> {
    for (const owner of await readdir(this.root, { withFileTypes: true })) {
      const ownerPath = join(this.root, owner.name);
      if (!owner.isDirectory() || !ownerExists(owner.name)) {
        await rm(ownerPath, { recursive: true, force: true });
        continue;
      }
      for (const f of await readdir(ownerPath, { withFileTypes: true })) {
        const m = /^(.+)\.jpg$/.exec(f.name);
        if (f.isFile() && m && isLive(owner.name, m[1] as string)) continue;
        await rm(join(ownerPath, f.name), { recursive: true, force: true });
      }
    }
  }
}

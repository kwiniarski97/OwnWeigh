import { shareAsync } from 'expo-sharing';
import { makeTestDb } from '../../test/helpers/test-db';
import { makeMemoryPhotoFs } from '../../test/helpers/photo-fs';
import { shareExport } from './share';

jest.mock('expo-file-system', () => {
  class File {
    name: string;
    uri: string;
    constructor(_dir: unknown, name: string) {
      this.name = name;
      this.uri = `file:///cache/${name}`;
    }
    create() {}
    write() {
      return Promise.resolve();
    }
    delete() {}
    open() {
      return { writeBytesSync: () => undefined, close: () => undefined };
    }
  }
  return { File, Paths: { cache: { list: () => [] } } };
});
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(() => Promise.resolve()) }));

const ME = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';

describe('shareExport', () => {
  it('opens the share sheet inside the lock hold', async () => {
    const order: string[] = [];
    (shareAsync as jest.Mock).mockImplementation(() => {
      order.push('share');
      return Promise.resolve();
    });
    const hold = jest.fn((p: Promise<unknown>) => {
      order.push('hold');
      return p;
    });
    await shareExport(makeTestDb(), ME, 'json', {
      fs: makeMemoryPhotoFs(),
      ensureOwn: () => Promise.resolve(),
      hold: hold as <T>(p: Promise<T>) => Promise<T>,
    });
    expect(hold).toHaveBeenCalledTimes(1);
    // the share call is made, then handed to the hold before anything else can run
    expect(order).toEqual(['share', 'hold']);
    expect(hold.mock.calls[0][0]).toBeInstanceOf(Promise);
  });
});

import { resolve } from 'node:path';
import { resolveStaticRequest } from './servePath';

const dist = '/tmp/drum-dist';

describe('resolveStaticRequest', () => {
  it('serves root paths and index for the base prefix', () => {
    expect(resolveStaticRequest('/', '/', dist)).toBe(resolve(dist, 'index.html'));
    expect(resolveStaticRequest('/app.js', '/', dist)).toBe(resolve(dist, 'app.js'));
    expect(resolveStaticRequest('/drum-machine', '/drum-machine/', dist)).toBe(
      resolve(dist, 'index.html'),
    );
    expect(resolveStaticRequest('/drum-machine/', '/drum-machine/', dist)).toBe(
      resolve(dist, 'index.html'),
    );
    expect(resolveStaticRequest('/drum-machine/app.js', '/drum-machine/', dist)).toBe(
      resolve(dist, 'app.js'),
    );
  });

  it('rejects paths outside the base prefix or the dist directory', () => {
    expect(resolveStaticRequest('/other/app.js', '/drum-machine/', dist)).toBeNull();
    expect(resolveStaticRequest('/drum-machine-other/app.js', '/drum-machine/', dist)).toBeNull();
    expect(resolveStaticRequest('/../drum-dist-other/app.js', '/', dist)).toBeNull();
  });
});

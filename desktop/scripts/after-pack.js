const fs = require('fs');
const path = require('path');

const RUNTIME_ROOT_DEPS = [
  'compression',
  'cors',
  'dotenv',
  'express',
  'helmet',
  'jsonwebtoken',
  '@prisma/client',
  '@prisma/client-sqlite',
  '.prisma',
];

const collectRuntimePackagePaths = (nodeModulesDir) => {
  const visited = new Set();
  const queue = [...RUNTIME_ROOT_DEPS];
  const dirsToCopy = new Set();

  while (queue.length > 0) {
    const pkgName = queue.shift();
    if (visited.has(pkgName)) continue;
    visited.add(pkgName);

    const pkgDir = path.join(nodeModulesDir, pkgName);
    if (!fs.existsSync(pkgDir)) continue;

    dirsToCopy.add(pkgName);

    const pkgJsonPath = path.join(pkgDir, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      try {
        const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
        const deps = Object.keys(pkgJson.dependencies || {});
        for (const dep of deps) {
          if (!visited.has(dep)) queue.push(dep);
        }
      } catch {
        // ignore invalid package.json
      }
    }
  }

  return Array.from(dirsToCopy);
};

const shouldKeepFile = (normalizedPath) => {
  // Drop maps, TypeScript definitions, markdown docs, and test folders
  if (
    normalizedPath.endsWith('.map') ||
    normalizedPath.endsWith('.d.ts') ||
    normalizedPath.endsWith('.d.mts') ||
    normalizedPath.endsWith('.md') ||
    normalizedPath.includes('/__tests__/') ||
    normalizedPath.includes('/test/') ||
    normalizedPath.includes('/tests/')
  ) {
    return false;
  }

  // Drop non-Windows native Prisma engines
  if (
    normalizedPath.endsWith('.so.node') ||
    normalizedPath.includes('darwin') ||
    normalizedPath.includes('debian') ||
    normalizedPath.includes('rhel')
  ) {
    return false;
  }

  // Trim Prisma client bloat (WASM base64, edge/browser/react-native/binary/generator-build)
  const isPrismaPkg =
    normalizedPath.includes('/@prisma/client/') ||
    normalizedPath.includes('/@prisma/client-sqlite/') ||
    normalizedPath.includes('/.prisma/');

  if (isPrismaPkg) {
    if (
      normalizedPath.includes('/generator-build') ||
      normalizedPath.includes('wasm') ||
      normalizedPath.includes('edge') ||
      normalizedPath.includes('react-native') ||
      normalizedPath.includes('index-browser') ||
      normalizedPath.endsWith('/binary.js') ||
      normalizedPath.endsWith('/binary.mjs') ||
      normalizedPath.endsWith('/sql.js') ||
      normalizedPath.endsWith('/sql.mjs') ||
      normalizedPath.endsWith('/extension.js') ||
      normalizedPath.includes('/runtime/client.') ||
      normalizedPath.includes('/runtime/library.mjs') ||
      normalizedPath.includes('/runtime/query_')
    ) {
      return false;
    }
  }

  return true;
};

/**
 * Copies ONLY the production runtime dependencies (excluding Prisma CLI,
 * @prisma/engines, pm2, nodemon, WASM edge runtimes, source maps, and .d.ts)
 * into resources/backend/node_modules before NSIS packaging.
 */
exports.default = async function afterPack(context) {
  const sourceNodeModules = path.resolve(__dirname, '../../backend/node_modules');
  const targetNodeModules = path.join(
    context.appOutDir,
    'resources',
    'backend',
    'node_modules'
  );

  if (!fs.existsSync(sourceNodeModules)) {
    throw new Error(`Missing backend/node_modules at ${sourceNodeModules}`);
  }

  const runtimePkgs = collectRuntimePackagePaths(sourceNodeModules);
  console.log(`[afterPack] Copying ${runtimePkgs.length} runtime packages -> ${targetNodeModules}`);
  fs.mkdirSync(targetNodeModules, { recursive: true });

  for (const pkgName of runtimePkgs) {
    const srcPkg = path.join(sourceNodeModules, pkgName);
    const destPkg = path.join(targetNodeModules, pkgName);
    fs.mkdirSync(path.dirname(destPkg), { recursive: true });

    fs.cpSync(srcPkg, destPkg, {
      recursive: true,
      force: true,
      filter: (src) => shouldKeepFile(src.replace(/\\/g, '/')),
    });
  }
};

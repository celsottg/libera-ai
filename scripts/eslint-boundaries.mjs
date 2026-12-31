import { realpathSync } from 'node:fs';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

function physicalPath(path) {
  try {
    return realpathSync.native(path);
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    // lintText pode apontar para um arquivo virtual sob um checkout via symlink.
    const parent = dirname(path);
    return parent === path ? path : join(physicalPath(parent), basename(path));
  }
}

const apiRoot = physicalPath(
  fileURLToPath(new URL('../apps/api/src/', import.meta.url)),
);
const webRoot = physicalPath(
  fileURLToPath(new URL('../apps/web/src/', import.meta.url)),
);
const clientRoot = physicalPath(
  fileURLToPath(new URL('../packages/api-client/', import.meta.url)),
);
const clientPackage = '@libera-ai/api-client';
const core = /^(?<module>(?:[^/]+\/)*?)(?<layer>domain|application)(?:\/|$)/;
const feature = /^features\/([^/]+)(?:\/|$)/;
const webModel = /(?:^|\/)model\//;
const modelLibraries =
  /^(?:react|react-dom|react-router|react-router-dom|@tanstack\/react-query)(?:\/|$)/;
const browserStorage = new Set(['localStorage', 'sessionStorage']);
const globalObjects = new Set(['window', 'self', 'globalThis', 'global']);

function from(root, filename) {
  return relative(root, filename).split(sep).join('/');
}

function inside(path) {
  return path !== '..' && !path.startsWith('../') && !isAbsolute(path);
}

function resolver(root) {
  const config = resolve(root, '../tsconfig.json');
  const options = ts.getParsedCommandLineOfConfigFile(
    config,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: ({ messageText }) => {
        throw new Error(ts.flattenDiagnosticMessageText(messageText, '\n'));
      },
    },
  ).options;
  const canonicalName = ts.createGetCanonicalFileName(
    ts.sys.useCaseSensitiveFileNames,
  );
  const cache = ts.createModuleResolutionCache(root, canonicalName, options);

  return (specifier, filename) => {
    const result = ts.resolveModuleName(
      specifier,
      filename,
      options,
      ts.sys,
      cache,
    ).resolvedModule;
    if (result) return physicalPath(result.resolvedFileName);
    // Os exemplos do lint usam caminhos virtuais, sem criar os arquivos de destino.
    if (specifier.startsWith('@/'))
      return physicalPath(resolve(root, specifier.slice(2)));
    if (specifier.startsWith('.') || isAbsolute(specifier))
      return physicalPath(resolve(dirname(filename), specifier));
    return null;
  };
}

const resolveApi = resolver(apiRoot);
const resolveWeb = resolver(webRoot);

function apiViolation(origin, target) {
  const destination = target?.match(core)?.groups;
  if (
    !destination ||
    destination.module !== origin.module ||
    (origin.layer === 'domain' && destination.layer !== 'domain') ||
    /(?:^|\/)(?:node_modules|generated|prisma)(?:\/|$)/.test(target)
  ) {
    return 'O núcleo da API só pode depender do próprio domínio e, na aplicação, da própria camada de aplicação.';
  }
}

function webViolation(origin, target, specifier, isClient, typeOnly) {
  const sourceFeature = origin.match(feature)?.[1];
  const targetFeature = target?.match(feature)?.[1];
  const targetApp = target === 'app' || target?.startsWith('app/');

  if (sourceFeature && targetFeature && sourceFeature !== targetFeature) {
    return 'Módulos de features compartilham dependências por shared.';
  }
  if (sourceFeature && targetApp) {
    return 'app organiza as features e não pode ser uma dependência delas.';
  }
  if (origin.startsWith('shared/') && (targetFeature || targetApp)) {
    return 'shared só pode ser consumida por app e features, sem depender delas.';
  }

  const isFactory = /^openapi-fetch(?:\/|$)/.test(specifier);
  if (webModel.test(origin)) {
    if (modelLibraries.test(specifier) || isFactory) {
      return 'model contém lógica pura e pode importar os tipos do contrato HTTP.';
    }
    if (
      !typeOnly &&
      (target?.startsWith('shared/api/') ||
        target?.startsWith('shared/ui/') ||
        target?.startsWith('shared/sessao/') ||
        targetApp ||
        (targetFeature && /\/(?:pages|components|api)\//.test(target)))
    ) {
      return 'model não depende de módulos de interface nem do cliente HTTP em execução.';
    }
  }
  if (
    (isFactory || isClient) &&
    !typeOnly &&
    !origin.startsWith('shared/api/')
  ) {
    return 'A criação do cliente HTTP pertence a shared/api.';
  }
}

function typeOnly(node) {
  if (node.importKind === 'type' || node.exportKind === 'type') return true;
  return (
    node.specifiers?.length > 0 &&
    node.specifiers.every(
      ({ importKind, exportKind }) =>
        importKind === 'type' || exportKind === 'type',
    )
  );
}

function literal(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string')
    return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
}

export const boundaries = {
  meta: {
    type: 'problem',
    schema: [],
  },
  create(context) {
    const filename = physicalPath(context.physicalFilename);
    const apiPath = from(apiRoot, filename);
    const api = inside(apiPath) && apiPath.match(core)?.groups;
    const web = from(webRoot, filename);
    if (!api && !inside(web)) return {};

    const restrictFetch = api || !web.startsWith('shared/api/');
    const source = context.sourceCode;
    const report = (node, message) => context.report({ node, message });

    function dependency(node, specifier, onlyTypes) {
      if (specifier === undefined) {
        report(
          node,
          'Declare a dependência com um caminho estático para verificar seus limites.',
        );
        return;
      }

      const resolved = (api ? resolveApi : resolveWeb)(specifier, filename);
      if (api) {
        const problem = apiViolation(api, resolved && from(apiRoot, resolved));
        if (problem) report(node, problem);
        return;
      }

      // O TypeScript resolve código do workspace e aliases para o mesmo caminho.
      const target = resolved && from(webRoot, resolved);
      const packageSpecifier =
        resolved
          ?.split(sep)
          .join('/')
          .split('/node_modules/')
          .slice(1)
          .at(-1)
          ?.replace(/^@types\//, '') ?? specifier;
      const isClient =
        specifier === clientPackage ||
        specifier.startsWith(clientPackage + '/') ||
        (resolved && inside(from(clientRoot, resolved)));
      const problem = webViolation(
        web,
        target,
        packageSpecifier,
        isClient,
        onlyTypes,
      );
      if (problem) report(node, problem);
    }

    function declaration(node) {
      if (node.source) dependency(node, literal(node.source), typeOnly(node));
    }

    function binding(node) {
      for (let scope = source.getScope(node); scope; scope = scope.upper) {
        const variable = scope.set.get(node.name);
        if (variable) return variable;
      }
    }

    function globalReference(node) {
      return node?.type === 'Identifier' && !binding(node)?.defs.length;
    }

    const fetchMessage = api
      ? 'O núcleo da API acessa serviços externos por portas.'
      : 'A comunicação HTTP da web usa o cliente de shared/api.';
    const storageMessage =
      'A web mantém sessão e dados em memória, sem armazenamento do navegador.';
    const clockMessage =
      'O núcleo da API recebe o instante pela porta de relógio.';

    function unwrapAssertion(node) {
      while (
        node?.type === 'TSAsExpression' ||
        node?.type === 'TSNonNullExpression'
      )
        node = node.expression;
      return node;
    }

    function isGlobalObject(node) {
      const expression = unwrapAssertion(node);
      return globalObjects.has(expression?.name) && globalReference(expression);
    }

    function isGlobalObjectOrAlias(node) {
      node = unwrapAssertion(node);
      if (isGlobalObject(node)) return true;
      if (node?.type !== 'Identifier') return false;
      const definition = binding(node)?.defs[0];
      return (
        definition?.type === 'Variable' &&
        definition.parent.kind === 'const' &&
        definition.node.id.type === 'Identifier' &&
        isGlobalObject(definition.node.init)
      );
    }

    function memberKey(key, computed) {
      return computed ? literal(key) : (key.name ?? literal(key));
    }

    function isGlobalDate(node) {
      return (
        (node?.name === 'Date' && globalReference(node)) ||
        (node?.type === 'MemberExpression' &&
          isGlobalObjectOrAlias(node.object) &&
          memberKey(node.property, node.computed) === 'Date')
      );
    }

    function checkDateCall(node) {
      if (api && node.arguments.length === 0 && isGlobalDate(node.callee))
        report(node, clockMessage);
    }

    function checkGlobalDestructuring(pattern, value) {
      if (pattern.type !== 'ObjectPattern' || !isGlobalObjectOrAlias(value))
        return;

      for (const property of pattern.properties) {
        if (property.type !== 'Property') continue;
        const key = memberKey(property.key, property.computed);
        if (restrictFetch && key === 'fetch') report(property, fetchMessage);
        if (!api && browserStorage.has(key)) report(property, storageMessage);
      }
    }

    return {
      ImportDeclaration: declaration,
      ExportNamedDeclaration: declaration,
      ExportAllDeclaration: declaration,
      TSImportType(node) {
        dependency(node, literal(node.source), true);
      },
      TSExternalModuleReference(node) {
        dependency(
          node,
          literal(node.expression),
          node.parent.importKind === 'type',
        );
      },
      ImportExpression(node) {
        if (api) {
          report(node, 'Use imports estáticos no núcleo da API.');
        } else {
          dependency(node, literal(node.source), false);
        }
      },
      NewExpression: checkDateCall,
      CallExpression(node) {
        checkDateCall(node);
        if (
          node.callee.type === 'Identifier' &&
          node.callee.name === 'require' &&
          globalReference(node.callee)
        ) {
          dependency(node, literal(node.arguments[0]), false);
        }
      },
      ...(!api &&
        webModel.test(web) && {
          'JSXElement, JSXFragment'(node) {
            report(
              node,
              'model contém lógica pura e deve manter a renderização fora dessa camada.',
            );
          },
        }),
      ...((restrictFetch || !api) && {
        'Program:exit'(node) {
          const global = source.getScope(node);
          const restricted = new Map();
          if (restrictFetch) restricted.set('fetch', fetchMessage);
          if (!api)
            for (const name of browserStorage)
              restricted.set(name, storageMessage);
          for (const [name, message] of restricted) {
            const references =
              global.set.get(name)?.references ?? global.through;
            for (const { identifier } of references) {
              if (identifier.name === name) report(identifier, message);
            }
          }
        },
        MemberExpression(node) {
          const key = memberKey(node.property, node.computed);
          if (isGlobalObjectOrAlias(node.object)) {
            if (restrictFetch && key === 'fetch') report(node, fetchMessage);
            if (!api && browserStorage.has(key)) report(node, storageMessage);
          }
          if (api && key === 'now' && isGlobalDate(node.object))
            report(node, clockMessage);
        },
        VariableDeclarator(node) {
          checkGlobalDestructuring(node.id, node.init);
        },
        'AssignmentExpression, AssignmentPattern'(node) {
          checkGlobalDestructuring(node.left, node.right);
        },
      }),
    };
  },
};

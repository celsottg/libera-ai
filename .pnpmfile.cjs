module.exports = {
  hooks: {
    readPackage(manifest) {
      // A API executa o cliente gerado. O CLI continua instalado para gerar e migrar.
      if (
        manifest.name === '@prisma/client' &&
        manifest.peerDependenciesMeta?.prisma?.optional
      ) {
        delete manifest.peerDependencies.prisma;
        delete manifest.peerDependenciesMeta.prisma;
      }
      return manifest;
    },
  },
};

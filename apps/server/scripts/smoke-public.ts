import { kabumAdapter } from '../src/platforms/kabum/adapter.js';
import type { PlatformAccountContext } from '../src/platforms/types.js';

async function main() {
  const ctx: PlatformAccountContext = {
    workspaceId: 'smoke',
    config: { awinPublisherId: '000000' },
    credentials: {},
    skipRateLimit: false,
  };

  console.log('1) Buscando "ssd" no catálogo público da KaBuM!...');
  const items = await kabumAdapter.search!(ctx, { keywords: ['ssd'] });
  console.log(`   -> Encontrados ${items.length} itens disponíveis.`);

  if (items.length === 0) {
    console.log('   -> Nenhum item retornado.');
    return;
  }

  const first = items[0]!;
  console.log('   -> Primeiro item mapeado:', {
    externalId: first.externalId,
    title: first.title,
    price: first.price,
    originalPrice: first.originalPrice,
    platformDiscount: first.platformDiscount,
    pix: first.extra?.pix ?? false,
    canonicalUrl: first.canonicalUrl,
  });

  console.log(`2) Resolvendo produto ${first.externalId} via GET /products/${first.externalId}...`);
  const resolved = await kabumAdapter.resolveProduct(ctx, first.canonicalUrl);
  if (resolved) {
    console.log('   -> Resolvido:', {
      externalId: resolved.externalId,
      title: resolved.title,
      price: resolved.price,
      originalPrice: resolved.originalPrice,
      platformDiscount: resolved.platformDiscount,
      imageUrl: resolved.imageUrl,
    });
  } else {
    console.log('   -> resolveProduct retornou null');
  }
}

main().catch((err) => {
  console.error('Smoke falhou:', err);
  process.exit(1);
});

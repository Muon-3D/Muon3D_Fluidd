/**
 * What this product is called (KAN-14819): write it from here, never as words of its own.
 * The product's name is not translated. Locale files say `@:(app.product)`, filled in by plugins/i18n.ts.
 * The shared header's list (muon-products.json) and the static pages say it in words, pinned by a test.
 */

/** The name alone, beside MUON3D: the header lock-up, the product switcher and the tab's title. */
export const PRODUCT = 'Print'

/** In a sentence, where "Print" alone would read as the verb. */
export const PRODUCT_FULL = `Muon3D ${PRODUCT}`

// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
    site: 'https://crimsonprince.github.io',
    base: '/',
    build: {
        inlineStylesheets: 'always',
    },
});

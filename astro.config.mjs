// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
    // Change to 'https://3rdscouts.ie' when moving to production
    site: 'https://test.3rdscouts.ie',
    base: '/',
    build: {
        inlineStylesheets: 'always',
    },
});

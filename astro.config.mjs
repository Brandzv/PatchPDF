import { defineConfig, fontProviders } from 'astro/config';

export default defineConfig({
    experimental: {
        fonts: [{
            provider: fontProviders.fontsource(),
            name: "Atkinson Hyperlegible",
            cssVariable: "--font-atkinson",
            weights: [400, 700],
        }]
    }
});

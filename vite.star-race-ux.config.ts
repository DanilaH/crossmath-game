import { defineConfig } from 'vite';
export default defineConfig({
 base:'./',define:{__CROSSMATH_LEAGUE__:'false',__CROSSMATH_ADDITIONAL_BANK__:'true'},
 build:{target:'es2022',assetsInlineLimit:10000000,modulePreload:false,outDir:'.test-output/star-race-ux/site',rollupOptions:{input:'star-race-ux.html',output:{inlineDynamicImports:true}}}
});

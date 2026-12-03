import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:'capture.spec.ts',workers:1,timeout:90000,use:{browserName:'chromium',viewport:{width:390,height:680},deviceScaleFactor:3,reducedMotion:'reduce',serviceWorkers:'block',trace:'off'},outputDir:'../../../factory/evidence/play-daylight-1016a/browser'});

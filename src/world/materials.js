// Shared world materials. Ground materials use world-space UVs and react to rain (wet sheen + puddles).
import * as THREE from 'three';
import { worldTime } from './foliage.js';
import { createGlassMaterial } from './facade3d.js';
import { weathered } from './weathershader.js';
import { shopTexture, wearTexture } from './shopart.js';
import { IS_TOUCH } from '../core/device.js';

export function createWorldMaterials(T, env) {
  const wet = env.wetUniform; // { value: 0..1 }
  const M = {};
  const std = (set, opts = {}) => new THREE.MeshStandardMaterial({ map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, metalness: 0, ...opts });
  // Ground patch: rain (darker, glossy film, standing puddles) plus large-scale variation from world-space noise so tiling never shows.
  const VARY = {
    road: `float gA = texture2D( uNoise, vGtmW * 0.0047 ).r, gB = texture2D( uNoise, vGtmW * 0.041 + 0.3 ).r, gC = texture2D( uNoise, vGtmW * 0.19 ).r;
          diffuseColor.rgb *= 0.74 + gA * 0.34 + gB * 0.07 + ( gC - 0.5 ) * 0.1; float gPatch = smoothstep( 0.6, 0.615, texture2D( uNoise, vGtmW.yx * 0.0113 ).r ); diffuseColor.rgb *= 1.0 - gPatch * 0.13;
          // cracks, crazing, oil and tar bands; how worn the road is changes from one stretch to the next
          vec3 gK = texture2D( uWear, vGtmW * 0.0833 ).rgb, gL = texture2D( uWear, mat2( 0.8, 0.6, -0.6, 0.8 ) * vGtmW * 0.061 + 0.37 ).rgb; float gOld = smoothstep( 0.4, 0.62, texture2D( uNoise, vGtmW * 0.0091 + 0.2 ).r );
          float gCrack = max( gK.r * gOld, gL.r * ( 0.25 + 0.5 * gOld ) ), gOil = gK.g * 0.8 * gOld + gL.g * 0.35;
          diffuseColor.rgb *= ( 1.0 - gCrack * 0.68 ) * ( 1.0 - gOil * 0.42 ) * ( 1.0 + gK.b * 0.35 - gL.b * 0.22 );
          roughnessFactor = clamp( roughnessFactor + 0.28 + ( gC - 0.5 ) * 0.12 - gOil * 0.1, 0.0, 1.0 );`,
    slab: `float gA = texture2D( uNoise, vGtmW * 0.0071 ).r, gB = texture2D( uNoise, vGtmW * 0.083 ).r, gC = texture2D( uNoise, vGtmW * 0.37 ).r;
          diffuseColor.rgb *= 0.74 + gA * 0.26 + gB * 0.26 + ( gC - 0.5 ) * 0.16; float gStain = smoothstep( 0.6, 0.8, texture2D( uNoise, vGtmW.yx * 0.057 + 0.7 ).r ); diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.72, 0.72, 0.7 ), gStain );`,
    grass: `float gA = texture2D( uNoise, vGtmW * 0.0053 ).r, gB = texture2D( uNoise, vGtmW * 0.031 + 0.4 ).r, gC = texture2D( uNoise, vGtmW * 0.23 ).r;
          #ifdef USE_MAP
            vec3 gM = texture2D( map, mat2( 0.31, 0.21, -0.21, 0.31 ) * vMapUv ).rgb; diffuseColor.rgb *= mix( vec3( 1.0 ), gM / vec3( 0.117, 0.153, 0.03 ), 0.45 );
          #endif
          diffuseColor.rgb *= mix( vec3( 0.62, 0.92, 0.7 ), vec3( 1.02, 1.0, 0.86 ), smoothstep( 0.3, 0.72, gA * 0.45 + gB * 0.55 ) ) * ( 0.72 + gC * 0.5 ); roughnessFactor = 0.9;`,
    // concrete yards: cast in bays about five metres square, with dark joints, each bay a slightly different tone, plus wide stains
    yard: `float gA = texture2D( uNoise, vGtmW * 0.0071 ).r, gB = texture2D( uNoise, vGtmW * 0.083 ).r, gC = texture2D( uNoise, vGtmW * 0.37 ).r;
          diffuseColor.rgb *= 0.7 + gA * 0.26 + gB * 0.22 + ( gC - 0.5 ) * 0.16; float gStain = smoothstep( 0.55, 0.8, texture2D( uNoise, vGtmW.yx * 0.031 + 0.7 ).r ); diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.66, 0.66, 0.63 ), gStain );
          vec2 gU = vec2( vGtmW.x * 0.9397 + vGtmW.y * 0.342, vGtmW.y * 0.9397 - vGtmW.x * 0.342 ) / 5.2; vec2 gF = fwidth( gU ); vec2 gD = abs( fract( gU ) - 0.5 );
          vec2 gJ = smoothstep( vec2( 0.493 ) - gF, vec2( 0.4975 ), gD ); float gFade = clamp( 1.0 - max( gF.x, gF.y ) * 22.0, 0.0, 1.0 );
          float gBay = texture2D( uNoise, ( floor( gU ) + 0.5 ) * 0.137 ).r; diffuseColor.rgb *= ( 1.0 + ( gBay - 0.5 ) * 0.2 * gFade ) * ( 1.0 - max( gJ.x, gJ.y ) * 0.42 * gFade );`,
    none: '',
  };
  // where the ground is cut away for the dig site: centre x and z, then sine and cosine of its heading (all zero: nothing is cut)
  M.dig = { value: new THREE.Vector4(0, 0, 0, 0) }; const CUT = `{ vec2 dq = vGtmW - uDig.xy; if ( dot( uDig.zw, uDig.zw ) > 0.5 && abs( dq.x * uDig.w - dq.y * uDig.z ) < 30.0 && abs( dq.x * uDig.z + dq.y * uDig.w ) < 21.0 ) discard; }`;
  const ground = (mat, kind = 'none', puddles = 1, cut = false) => {
    mat.onBeforeCompile = sh => {
      sh.uniforms.uWet = wet; sh.uniforms.uNoise = { value: T.noise.map }; sh.uniforms.uDig = M.dig; if (kind === 'road') sh.uniforms.uWear = { value: M.wear };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGtmW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGtmW = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWet;\nuniform sampler2D uNoise;' + (kind === 'road' ? '\nuniform sampler2D uWear;' : '') + '\nuniform vec4 uDig;\nvarying vec2 vGtmW;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + (cut ? CUT : ''))
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          ${VARY[kind]}
          float gtmPuddle = 0.0, gtmWet = clamp( uWet * 1.4, 0.0, 1.0 );
          if ( gtmWet > 0.0 ) {
            float gtmN = texture2D( uNoise, vGtmW * 0.021 ).r * 0.65 + texture2D( uNoise, vGtmW * 0.093 ).r * 0.35;
            gtmPuddle = smoothstep( 0.52, 0.68, gtmN ) * ${puddles.toFixed(2)};
            // damp ground is darker and only a little glossy; standing water is a dark mirror. The contrast between the two is what reads as wet.
            float gtmDamp = texture2D( uNoise, vGtmW * 0.31 ).r;
            roughnessFactor = mix( roughnessFactor, mix( 0.46 + gtmDamp * 0.2, 0.035, gtmPuddle ), gtmWet );
            diffuseColor.rgb *= mix( 1.0, mix( 0.5 + gtmDamp * 0.1, 0.34, gtmPuddle ), gtmWet );
          }`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          normal = normalize( mix( normal, nonPerturbedNormal, gtmPuddle * gtmWet ) );`);
    };
    mat.customProgramCacheKey = () => 'gtm-ground-' + kind + puddles + (cut ? 'cut' : '');
    return mat;
  };
  M.wear = wearTexture(IS_TOUCH);
  const P = k => !!T[k]?.photo, vary = (k, kind) => P(k) ? kind : 'none';
  M.road = ground(std(T.asphalt), vary('asphalt', 'road'));
  M.lot = ground(std(T.asphaltOld), vary('asphaltOld', 'road')); if (P('asphaltOld')) M.lot.color.setRGB(1.45, 1.42, 1.36);
  M.walk = ground(std(T.pavement, { side: THREE.DoubleSide }), vary('pavement', 'slab'), 0.5);
  M.plaza = ground(std(T.paving, { side: THREE.DoubleSide }), vary('paving', 'slab'), 0.6);
  M.kerb = ground(std(T.kerb, { side: THREE.DoubleSide }), vary('kerb', 'slab'), 0.2);
  M.gravel = ground(std(T.gravel), vary('gravel', 'slab'), 0.2);
  M.yard = ground(std(T.concrete, { vertexColors: true }), vary('concrete', 'yard'), 0.7);
  M.green = ground(std(T.grass, { vertexColors: true }), vary('grass', 'grass'), 0, true);
  M.meadow = ground(std(T.meadow, { vertexColors: true }), vary('meadow', 'grass'), 0);
  M.field = ground(std(T.field, { vertexColors: true }), vary('field', 'slab'), 0.3);
  M.wood = ground(std(T.forestFloor), vary('forestFloor', 'slab'), 0.3);
  M.bank = ground(std(T.bank), vary('bank', 'slab'), 0);
  if (P('grass')) for (const m of [M.green, M.meadow]) { m.color.setRGB(0.8, 1.02, 0.86); m.normalScale.set(0.7, 0.7); }
  // River: two drifting ripple layers, peaty colour, and reflections that darken near the horizon where banks and trees would be mirrored.
  M.water = new THREE.MeshStandardMaterial({ color: 0x1a221a, roughness: 0.07, metalness: 0, normalMap: T.waterNormal.normalMap, envMapIntensity: 1.1 }); M.water.normalScale.set(0.22, 0.22);
  M.water.onBeforeCompile = sh => {
    sh.uniforms.uTime = worldTime;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <normal_fragment_maps>', `vec3 wA = texture2D( normalMap, vNormalMapUv * 1.7 + vec2( uTime * 0.021, uTime * 0.013 ) ).xyz * 2.0 - 1.0, wB = texture2D( normalMap, vNormalMapUv.yx * 0.47 + vec2( -uTime * 0.009, uTime * 0.017 ) ).xyz * 2.0 - 1.0;
        float wF = 1.0 / ( 1.0 + length( vViewPosition ) * 0.02 ); vec3 mapN = normalize( vec3( ( wA.xy + wB.xy ) * normalScale * wF, 1.0 ) ); normal = normalize( tbn * mapN );`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        { vec3 wR = inverseTransformDirection( reflect( -geometryViewDir, geometryNormal ), viewMatrix ); radiance *= mix( 0.3, 1.0, smoothstep( 0.03, 0.34, wR.y ) ); }`);
  };
  M.underlay = new THREE.MeshBasicMaterial({ color: 0x1d2a22 }); M.underlay.onBeforeCompile = sh => { sh.uniforms.uDig = M.dig; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGtmW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGtmW = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uDig;\nvarying vec2 vGtmW;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + CUT); };
  // road paint, scuffed through to the asphalt
  M.marking = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  M.marking.onBeforeCompile = sh => {
    sh.uniforms.uNoise = { value: T.noise.map };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGtmW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGtmW = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise;\nvarying vec2 vGtmW;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n float wear = texture2D( uNoise, vGtmW * 1.7 ).r * 0.6 + texture2D( uNoise, vGtmW * 0.11 ).r * 0.4; diffuseColor.rgb = mix( diffuseColor.rgb * 0.82, vec3( 0.09 ), smoothstep( 0.5, 0.72, wear ) * 0.75 );');
  };
  // roofs / tiled walls
  M.slate = std(T.slate, { vertexColors: true, envMapIntensity: 0.7 }); if (P('slate')) { M.slate.color.setRGB(0.62, 0.66, 0.74); M.slate.roughness = 0.72; } else M.slate.color.setRGB(0.5, 0.52, 0.56);
  M.rooftile = std(T.rooftile, { vertexColors: true });
  M.flatRoof = std(T.flatRoof, { vertexColors: true });
  M.metalRoof = std(T.metalRoof, { vertexColors: true, metalness: 0.35 });
  M.stone = std(T.stone, { vertexColors: true }); if (T.stone.photo) M.stone.color.setRGB(0.74, 0.82, 0.97);   // the picture is of a warm sandstone; Navan's walls are grey limestone
  M.renderWall = std(T.renderWall, { vertexColors: true });
  M.blockWall = std(T.blockWall || T.renderWall, { vertexColors: true });   // bare blockwork garden walls
  M.brickWall = std(T.brickWall, { vertexColors: true });
  // the brick picture is a very hot red; Irish town brick is browner. Each building then has its own shade on top
  if (T.brickWall.photo) { M.brickWall.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n{ float bL = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( bL ), 0.4 ) * vec3( 1.22, 1.16, 1.0 ); }'); }; M.brickWall.customProgramCacheKey = () => 'gtm-brick'; }
  M.dash = std(T.dash || T.renderWall, { vertexColors: true });   // pebble-dash (photo set only; plain render otherwise)
  M.trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });   // painted joinery, sills, gutters
  M.glass3d = createGlassMaterial(shopTexture(IS_TOUCH));
  M.hedge = std(T.hedge, { vertexColors: true });
  M.fence = std(T.fence, { vertexColors: true });
  for (const [k, w] of [['renderWall', 1], ['blockWall', 1], ['brickWall', 0.7], ['dash', 1], ['stone', 0.6], ['trim', 0.45], ['fence', 0.6], ['slate', 0.8], ['rooftile', 0.8], ['flatRoof', 0.9], ['metalRoof', 0.6]]) weathered(M[k], T.noise.map, w);
  M.contact = new THREE.MeshBasicMaterial({ color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  M.metres = {}; for (const k of Object.keys(T)) if (T[k].metres) M.metres[k] = T[k].metres;
  // lamps
  M.lampHead = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffe2b0, emissiveIntensity: 0, roughness: 0.3 });
  const pc = document.createElement('canvas'); pc.width = pc.height = 128; const g = pc.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,214,150,0.55)'); gr.addColorStop(0.35, 'rgba(255,200,130,0.25)'); gr.addColorStop(1, 'rgba(255,190,120,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const pt = new THREE.CanvasTexture(pc); pt.colorSpace = THREE.SRGBColorSpace;
  M.lightPool = new THREE.MeshBasicMaterial({ map: pt, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false });
  M.signalLens = new THREE.MeshBasicMaterial({ toneMapped: false });
  return M;
}

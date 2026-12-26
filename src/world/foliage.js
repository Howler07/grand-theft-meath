// Shared foliage shading: wind sway, light shining through leaves, mip-corrected alpha so crowns do not thin out in the distance.
import * as THREE from 'three';
export const worldTime = { value: 0 }, windAmount = { value: 0.3 };

export function photoLeafMaterial(map, { sway = 0.05, alphaTest = 0.42, translucency = 1, up = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest, side: THREE.DoubleSide, roughness: 0.75, metalness: 0, vertexColors: true, alphaToCoverage: true, envMapIntensity: 0.85 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = worldTime; sh.uniforms.uWind = windAmount;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uWind;').replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 wp = position;
        #ifdef USE_INSTANCING
          wp += instanceMatrix[3].xyz;
        #endif
        float ph = uTime * 1.6 + wp.x * 0.7 + wp.z * 0.9 + position.y * 0.6; float amp = ${sway.toFixed(3)} * (0.35 + uWind * 1.6) ${up ? '* uv.y * uv.y' : '* smoothstep(0.6, 3.0, position.y)'};
        transformed.xz += vec2(sin(ph), cos(ph * 0.83)) * amp + vec2(sin(ph * 3.7 + position.x * 5.0)) * amp * 0.25; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { vec2 ts = vMapUv * vec2(textureSize(map, 0)); vec2 dx = dFdx(ts), dy = dFdy(ts); float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)))); diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + lod * 0.3)); }`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      // cheaper than the stock shader where crowns overlap many layers deep: single-tap shadows and no specular reflection lookup
      .replace('#include <shadowmap_pars_fragment>', THREE.ShaderChunk.shadowmap_pars_fragment.replace('defined( SHADOWMAP_TYPE_PCF_SOFT )', 'defined( SHADOWMAP_UNUSED )').replace('shadowCoord.z += shadowBias;', 'shadowCoord.z += shadowBias - 0.0014;'))
      .replace('#include <lights_fragment_maps>', '#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )\n iblIrradiance += getIBLIrradiance( geometryNormal );\n#endif')
      .replace('#include <lights_fragment_begin>', `#define SUN_FACING
      #include <lights_fragment_begin>
      #if NUM_DIR_LIGHTS > 0
        { float back = saturate(0.35 - dot(geometryNormal, directLight.direction)) * 0.35 + pow(saturate(dot(-geometryViewDir, directLight.direction)), 3.0) * 0.6;
          reflectedLight.directDiffuse += directLight.color * BRDF_Lambert(diffuseColor.rgb * vec3(1.1, 1.2, 0.45)) * back * ${translucency.toFixed(2)}; }
      #endif`)
      // a flat card catches the sun's glint as one sheet, which turned whole sunlit crowns white; real leaves scatter it in every direction
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= 0.14; reflectedLight.indirectSpecular *= 0.4;');
  };
  m.customProgramCacheKey = () => `gtm-photoleaf2-${sway}-${translucency}-${up}`; m.name = 'photoLeaf'; return m;
}

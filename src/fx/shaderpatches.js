// Global edits to three.js shader chunks; must be imported before any material is compiled.
import * as THREE from 'three';
const C = THREE.ShaderChunk;
const swap = (chunk, from, to) => { if (!C[chunk].includes(from)) { console.warn('shader patch skipped', chunk); return; } C[chunk] = C[chunk].replace(from, to); };

// Aerial perspective: exponential build-up of haze from fogNear, reaching full density exactly at fogFar (tile pop-in distance).
swap('fog_fragment', 'float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );', `float fogT = max( 0.0, vFogDepth - fogNear ) / ( fogFar - fogNear );
    float fogFactor = max( 1.0 - exp( - pow( fogT * 1.25, 1.5 ) ), smoothstep( 0.72, 1.0, fogT ) );`);
// Street lights: the pool is filled nearest-first, so when light 0 is dark (daytime) the whole loop is skipped.
swap('lights_fragment_begin', '\tPointLight pointLight;\n', '\tif ( pointLights[ 0 ].color.r > 0.0 ) {\n\tPointLight pointLight;\n');
swap('lights_fragment_begin', '\t#pragma unroll_loop_end\n#endif\n#if ( NUM_SPOT_LIGHTS > 0 )', '\t#pragma unroll_loop_end\n\t}\n#endif\n#if ( NUM_SPOT_LIGHTS > 0 )');
// Surfaces facing away from the sun need no shadow lookup.
swap('lights_fragment_begin', '( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]', '( SUN_FACING directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]');
C.lights_fragment_begin = '#ifndef SUN_FACING\n#define SUN_FACING dot( geometryNormal, directLight.direction ) > 0.0 &&\n#endif\n' + C.lights_fragment_begin;
// Fade sun shadows out towards the edge of the shadow map instead of cutting them off.
swap('shadowmap_pars_fragment', 'return mix( 1.0, shadow, shadowIntensity );', 'vec2 shE = abs( shadowCoord.xy - 0.5 ); shadow = mix( shadow, 1.0, smoothstep( 0.43, 0.495, max( shE.x, shE.y ) ) );\n\t\treturn mix( 1.0, shadow, shadowIntensity );');

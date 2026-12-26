// Weather on anything built: nothing in a town is one clean colour. Walls take long blotches of lighter and darker render, dark
// runs where rain comes down the face, a splashed and grimy foot and a green tinge where they stay damp; roofs and the tops of walls
// take lichen and broad uneven tone. All from world position, so it never repeats and costs five noise lookups.
export const WEATHER = {
  vertPars: 'varying vec3 vWthP, vWthN;',
  vertMain: 'vWthP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vWthN = mat3( modelMatrix ) * objectNormal;',
  fragPars: 'uniform sampler2D uWNoise;\nvarying vec3 vWthP, vWthN;',
  fragMain: k => `
        { vec3 wN = normalize( vWthN ); float wWall = 1.0 - smoothstep( 0.35, 0.75, abs( wN.y ) ); const float wK = ${k.toFixed(2)};
          vec2 wT = wWall > 0.5 ? vec2( vWthP.x * wN.z - vWthP.z * wN.x, vWthP.y ) : vWthP.xz;
          float wA = texture2D( uWNoise, wT * 0.013 ).r, wB = texture2D( uWNoise, wT * 0.11 + 0.37 ).r;
          float wS = texture2D( uWNoise, vec2( wT.x * 0.83, wT.y * 0.031 ) ).r, wS2 = texture2D( uWNoise, vec2( wT.x * 0.19 + 0.5, wT.y * 0.011 + 0.2 ) ).r;
          float wLum = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ), wPale = smoothstep( 0.08, 0.5, wLum );   // dirt shows on pale paint, hardly at all on dark
          diffuseColor.rgb *= 1.0 + ( ( wA - 0.5 ) * 0.42 + ( wB - 0.5 ) * 0.16 ) * wK;
          float wRun = smoothstep( 0.52, 0.82, wS ) * ( 0.2 + 0.8 * smoothstep( 0.35, 0.7, wS2 ) ) * ( 0.25 + 0.75 * smoothstep( 0.38, 0.62, texture2D( uWNoise, wT * 0.043 + 0.71 ).r ) ) * wWall;   // runs come in patches, under whatever sheds water above
          diffuseColor.rgb *= 1.0 - wRun * ( 0.1 + 0.24 * wPale ) * wK;
          float wFoot = ( 1.0 - smoothstep( 0.03, 0.22 + wB * 0.8, vWthP.y ) ) * wWall;
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.52, 0.52, 0.45 ), wFoot * ( 0.4 + 0.5 * wPale ) * wK );
          float wAlg = smoothstep( 0.56, 0.76, wA ) * ( 1.0 - smoothstep( 0.15, 1.9, vWthP.y ) ) * wWall;
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.6, 0.72, 0.46 ), wAlg * 0.7 * wPale * wK );
          float wLich = smoothstep( 0.54, 0.7, wB * 0.55 + wA * 0.45 ) * ( 1.0 - wWall );
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.16, 1.12, 0.84 ) + vec3( 0.012, 0.012, 0.0 ), wLich * 0.4 * wK ); }`,
};
// patch a material that has no shader edits of its own (or whose edits leave <color_fragment> in place)
export function weathered(mat, noise, k = 1) {
  const prev = mat.onBeforeCompile, had = mat.customProgramCacheKey !== Object.getPrototypeOf(mat).customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : null;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r); sh.uniforms.uWNoise = { value: noise };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + WEATHER.vertPars).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WEATHER.vertMain);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + WEATHER.fragPars).replace('#include <color_fragment>', '#include <color_fragment>\n' + WEATHER.fragMain(k));
  };
  mat.customProgramCacheKey = () => (had ? had() : '') + 'wth' + k;
  return mat;
}

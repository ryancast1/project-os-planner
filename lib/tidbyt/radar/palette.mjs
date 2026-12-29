// RainViewer RGBA codes (Universal Blue -> TWC), 5 to 95 dBZ.
// https://www.rainviewer.com/files/rainviewer_api_colors_table.csv
// Identical high-end input colors use the first matching intensity.
const palette = new Map();
function add(input, output) {
  for (let i = 0; i < input.length; i += 8) {
    const key = parseInt(input.slice(i, i + 8), 16);
    if (!palette.has(key))
      palette.set(key, {
        dbz: 5 + i / 8,
        rgba: Buffer.from(output.slice(i, i + 8), "hex"),
      });
  }
}

add(
  "928871649e93756eaa9e7978b6a97e82c2b4828ccec08796d2c48ba0d6c88faadacc93b4" +
    "ded097be88ddeeff6cd1ebff51c5e8ff36bae5ff1baee2ff00a3e0ff009ad5ff0091caff" +
    "0088bfff007fb4ff0077aaff0070a3ff00699cff006295ff005b8eff005588ff005180ff" +
    "004e78ff004a70ff004768ffffee00ffffe000ffffd200ffffc500ffffb700ffffaa00ff" +
    "ff9f00ffff9500ffff8b00ffff8100ffff4400fff23600ffe62800ffd91b00ffcd0d00ff" +
    "c10000ffa80000ff8f0000ff760000ff5d0000ffffaaffffff9fffffff95ffffff8bffff" +
    "ff81ffffff77ffffff6cffffff62ffffff58ffffff4effffffffffffffffffffffffffff" +
    "ffffffffffffffffffffffffffffffffffffffffffffffffffffffff00ff00ff00ff00ff" +
    "00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff" +
    "00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff00ff" +
    "00ff00ff",
  "63eb63ff63eb63ff63eb63ff63eb63ff63eb63ff63eb63ff5be35bff53dc53ff4cd44cff" +
    "44cd44ff3dc63dff37be3bff31b639ff2bae37ff25a635ff1f9e34ff1c932eff198829ff" +
    "167d23ff13721eff116719ff0f6016ff0d5a13ff0c5411ff0a4e0eff08480cff074209ff" +
    "053c07ff033604ff023002ffffff00ffffe500ffffcb00ffffb200ffff9800ffff7f00ff" +
    "fa6500fff54c00fff03200ffeb1900ffe60000ffe10000ffdc0000ffd70000ffd20000ff" +
    "cd0000ffc30000ffb90000ffaf0000ffa50000ff9b0000ff960000ff910000ff8c0000ff" +
    "870000ff820000ff7d0000ff780000ff730000ff6e0000ff690000ff820031ff9c0062ff" +
    "b60094ffd000c5ffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" +
    "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" +
    "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" +
    "ffffffff",
);

add(
  "c3ffffbfc2ffffccc1ffffd8c0ffffe5bffffff2bfffffffb8f8ffffb2f2ffffabebffff" +
    "a5e5ffff9fdfffff98d8ffff92d2ffff8bcbffff85c5ffff7fbfffff78b8ffff72b2ffff" +
    "6babffff65a5ffff5f9fffff5b9bffff5898ffff5595ffff5292ffff4f8fffff4b8bffff" +
    "4888ffff4585ffff4282ffff3f7fffff3b7bffff3878ffff3575ffff3272ffff2f6fffff" +
    "2b6bffff2868ffff2565ffff2262ffff1f5fffff1b5bffff1858ffff1555ffff1252ffff" +
    "0f4fffff0c4bffff0948ffff0645ffff0242ffff003fffff003bffff0038ffff0035ffff" +
    "0032ffff002fffff002bffff0028ffff0025ffff0022ffff001fffff001bffff0018ffff" +
    "0015ffff0012ffff000fffff000cffff0009ffff0006ffff0002ffff0000ffff0000ffff" +
    "0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff" +
    "0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff" +
    "0000ffff",
  "cbffff3fcaffff4cc9ffff59c8ffff66c7ffff72c7ffff7fc6ffff8cc5ffff99c4ffffa5" +
    "c3ffffb2c3ffffbfc2ffffccc1ffffd8c0ffffe5bffffff2bfffffffb8f8ffffb2f2ffff" +
    "abebffffa5e5ffff9fdfffff98d8ffff92d2ffff8bcbffff85c5ffff7fbfffff78b8ffff" +
    "72b2ffff6babffff65a5ffff5f9fffff5b9bffff5898ffff5595ffff5292ffff4f8fffff" +
    "4b8bffff4888ffff4585ffff4282ffff3f7fffff3b7bffff3878ffff3575ffff3272ffff" +
    "2f6fffff2b6bffff2868ffff2565ffff2262ffff1f5fffff1b5bffff1858ffff1555ffff" +
    "1252ffff0f4fffff0c4bffff0948ffff0645ffff0242ffff003fffff003bffff0038ffff" +
    "0035ffff0032ffff002fffff002bffff0028ffff0025ffff0022ffff001fffff001bffff" +
    "0018ffff0015ffff0012ffff000fffff000cffff0009ffff0006ffff0002ffff0000ffff" +
    "0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff0000ffff" +
    "0000ffff",
);

export const echo = (rgba) => palette.get(rgba);

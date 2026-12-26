# `vein_dsp` — Pure-Blood 48 kHz Modular Eurorack DSP & `vein-dsp.wasm`

Zero-`unsafe`, zero-host-import modular synthesizer engine (`PolyBlepOsc`, 4-pole resonant ZDF `LadderFilter`, `AdsrEnv`, ping-pong `StereoDelay`, `blood_overdrive`, `ModularSynth`) compiled natively and to freestanding WebAssembly (`packages/dsp/dist/vein-dsp.wasm`) for `AudioWorkletGlobalScope`.

## Build `vein-dsp.wasm`

```sh
sh packages/dsp/build-wasm.sh
```

## Exported WASM ABI (`0` host imports)

Memory allocator (built-in Blood freestanding runtime):
- `memory: WebAssembly.Memory`
- `blood_alloc(bytes: i32, align: i32) -> ptr: i32` (use `align = 4` for `Float32Array`)
- `blood_free(ptr: i32, bytes: i32)`

Synth lifecycle & zero-alloc audio rendering (`handle: u64` = JS `bigint`, `0n` = invalid):
- `vein_dsp_abi_version() -> u32` (`0x0001_0000`)
- `vein_dsp_create(preset_id: i32) -> u64` (48 kHz)
- `vein_dsp_create_sr(preset_id: i32, sample_rate: f32) -> u64` (`8000..=192000`)
- `vein_dsp_destroy(handle: u64) -> i32` (`0` ok, `-1` invalid/stale handle)
- `vein_dsp_load_preset(handle: u64, preset_id: i32) -> i32` (`0=ArterialAcidBass`, `1=BloodCathedralPad`, `2=CyberPulseArp`)
- `vein_dsp_note_on(handle: u64, midi: i32, velocity: f32) -> i32`
- `vein_dsp_note_off(handle: u64) -> i32`
- `vein_dsp_set_param(handle: u64, param_id: i32, value: f32) -> i32`
- `vein_dsp_clear_cables(handle: u64) -> i32`
- `vein_dsp_add_cable(handle: u64, src_mod: i32, dst_param: i32, amount: f32) -> i32`
- `vein_dsp_render_block(handle: u64, out_l_ptr: i32, out_l_len: i32, out_r_ptr: i32, out_r_len: i32) -> i32` (returns rendered frame count `>= 0` or `-1`; every sample is finite in `[-1.0, 1.0]`, 0 heap allocs!)
- `vein_dsp_get_rms(handle: u64) -> f32`
- `vein_dsp_module_level(handle: u64, mod_id: i32) -> f32`

## ID Tables

| `param_id` | Field | Range / Encoding |
|---|---|---|
| `0` | `vco1_shape` | `0=Sine, 1=Saw, 2=Square, 3=Triangle, 4=Noise` |
| `1` | `vco2_shape` | `0=Sine, 1=Saw, 2=Square, 3=Triangle, 4=Noise` |
| `2` | `vco2_detune_semi` | `-24.0..=24.0` semitones |
| `3` | `vco1_level` | `0.0..=1.5` |
| `4` | `vco2_level` | `0.0..=1.5` |
| `5` | `sub_level` | `0.0..=1.5` |
| `6` | `lfo_shape` | `0=Sine, 1=Saw, 2=Square, 3=Triangle, 4=Noise` |
| `7` | `lfo_rate_hz` | `0.05..=40.0` Hz |
| `8` | `vcf_cutoff_hz` | `20.0..=20000.0` Hz |
| `9` | `vcf_resonance` | `0.0..=0.96` |
| `10` | `vcf_env_amt` | `-8000.0..=12000.0` Hz |
| `11` | `attack_s` | `0.001..=4.0` s |
| `12` | `decay_s` | `0.001..=4.0` s |
| `13` | `sustain` | `0.0..=1.0` |
| `14` | `release_s` | `0.001..=6.0` s |
| `15` | `drive_amount` | `1.0..=24.0` |
| `16` | `delay_time_l_s` | `0.001..=0.99` s |
| `17` | `delay_time_r_s` | `0.001..=0.99` s |
| `18` | `delay_feedback` | `0.0..=0.95` |
| `19` | `delay_mix` | `0.0..=1.0` |
| `20` | `master_gain` | `0.0..=2.0` |

- **`src_mod` (`0..=8`):** `0=Vco1`, `1=Vco2`, `2=Sub`, `3=Lfo`, `4=Vcf`, `5=Adsr`, `6=Delay`, `7=Drive`, `8=Master`
- **`dst_param` (`0..=6`):** `0=Vco1Pitch`, `1=Vco2Pitch`, `2=VcfCutoff`, `3=VcfResonance`, `4=DriveAmount`, `5=DelayMix`, `6=MasterAmp`
- **`preset_id` (`0..=2`):** `0=ArterialAcidBass`, `1=BloodCathedralPad`, `2=CyberPulseArp`

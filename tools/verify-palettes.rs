// SPDX-License-Identifier: CERN-OHL-S-2.0
// Verification aid: palette formulas transcribed verbatim from Tiliqua v1.2.1
// gateware/src/rs/lib/src/palette.rs (CERN-OHL-S-2.0, Sebastien Holzapfel).
// This is local research code, not an upstream file. Only std is required.

const PX_HUE_MAX: usize = 16;
const PX_INTENSITY_MAX: usize = 16;
const PALETTE_LEN: usize = PX_INTENSITY_MAX * PX_HUE_MAX;

const fn hue2rgb(p: f64, q: f64, mut t: f64) -> f64 {
    if t < 0.0 { t += 1.0; }
    if t > 1.0 { t -= 1.0; }
    if t < 1.0 / 6.0 { return p + (q - p) * 6.0 * t; }
    if t < 0.5 { return q; }
    if t < 2.0 / 3.0 { return p + (q - p) * (2.0 / 3.0 - t) * 6.0; }
    p
}

const fn hsl2rgb(h: f64, s: f64, l: f64) -> (u8, u8, u8) {
    if s == 0.0 {
        let gray = (l * 255.0) as u8;
        return (gray, gray, gray);
    }
    let q = if l < 0.5 { l * (1.0 + s) } else { l + s - l * s };
    let p = 2.0 * l - q;
    (
        (hue2rgb(p, q, h + 1.0 / 3.0) * 255.0) as u8,
        (hue2rgb(p, q, h) * 255.0) as u8,
        (hue2rgb(p, q, h + 1.0 / 3.0 - 1.0 / 3.0 - 1.0 / 3.0) * 255.0) as u8,
    )
}

const fn const_powf(base: f64, exp: i32) -> f64 {
    let mut result = 1.0;
    let mut i = 0;
    let (b, n) = if exp < 0 { (1.0 / base, -exp) } else { (base, exp) };
    while i < n { result *= b; i += 1; }
    result
}

const fn gen_exp() -> [(u8,u8,u8); PALETTE_LEN] {
    let mut lut = [(0u8,0u8,0u8); PALETTE_LEN];
    let fac = 1.35;
    let fac_n = const_powf(fac, PX_INTENSITY_MAX as i32);
    let mut i = 0;
    while i < PX_INTENSITY_MAX {
        let intensity = const_powf(fac, i as i32 + 1) / fac_n;
        let mut h = 0;
        while h < PX_HUE_MAX {
            let hue = h as f64 / PX_HUE_MAX as f64;
            lut[i * PX_HUE_MAX + h] = hsl2rgb(hue, 0.9, intensity);
            h += 1;
        }
        i += 1;
    }
    lut
}

const fn gen_linear() -> [(u8,u8,u8); PALETTE_LEN] {
    let mut lut = [(0u8,0u8,0u8); PALETTE_LEN];
    let mut i = 0;
    while i < PX_INTENSITY_MAX {
        let mut h = 0;
        while h < PX_HUE_MAX {
            lut[i * PX_HUE_MAX + h] = hsl2rgb(h as f64 / PX_HUE_MAX as f64, 0.9, i as f64 / PX_HUE_MAX as f64);
            h += 1;
        }
        i += 1;
    }
    lut
}

const fn gen_dim() -> [(u8,u8,u8); PALETTE_LEN] {
    let mut lut = [(0u8,0u8,0u8); PALETTE_LEN];
    let mut i = 0;
    while i < PX_INTENSITY_MAX {
        let mut h = 0;
        while h < PX_HUE_MAX {
            let (r,g,b) = hsl2rgb(h as f64 / PX_HUE_MAX as f64, 0.9, i as f64 / PX_HUE_MAX as f64);
            lut[i * PX_HUE_MAX + h] = (r / 2, g / 2, b / 2);
            h += 1;
        }
        i += 1;
    }
    lut
}

const fn gen_gray() -> [(u8,u8,u8); PALETTE_LEN] {
    let mut lut = [(0u8,0u8,0u8); PALETTE_LEN];
    let mut i = 0;
    while i < PX_INTENSITY_MAX {
        let gray = (i * 16) as u8;
        let mut h = 0;
        while h < PX_HUE_MAX { lut[i * PX_HUE_MAX + h] = (gray,gray,gray); h += 1; }
        i += 1;
    }
    lut
}

const fn gen_inv_gray() -> [(u8,u8,u8); PALETTE_LEN] {
    let mut lut = [(0u8,0u8,0u8); PALETTE_LEN];
    let mut i = 0;
    while i < PX_INTENSITY_MAX {
        let gray = 255 - (i * 16) as u8;
        let mut h = 0;
        while h < PX_HUE_MAX { lut[i * PX_HUE_MAX + h] = (gray,gray,gray); h += 1; }
        i += 1;
    }
    lut
}

const fn gen_inferno() -> [(u8,u8,u8); PALETTE_LEN] {
    const INFERNO_16: [(u8,u8,u8); 16] = [
        (0,0,4), (10,7,34), (32,12,74), (60,9,101),
        (87,16,110), (114,25,110), (140,41,99), (165,62,79),
        (187,86,57), (206,114,36), (222,143,17), (234,176,5),
        (242,210,37), (248,238,85), (252,252,139), (252,255,164),
    ];
    let mut lut = [(0u8,0u8,0u8); PALETTE_LEN];
    let mut i = 0;
    while i < PX_INTENSITY_MAX {
        let mut h = 0;
        while h < PX_HUE_MAX { lut[i * PX_HUE_MAX + h] = INFERNO_16[i]; h += 1; }
        i += 1;
    }
    lut
}

const fn gen_hueswap() -> [(u8,u8,u8); PALETTE_LEN] {
    let mut lut = [(0u8,0u8,0u8); PALETTE_LEN];
    let mut i = 0;
    while i < PX_INTENSITY_MAX {
        let mut h = 0;
        while h < PX_HUE_MAX {
            lut[i * PX_HUE_MAX + h] = if i == 0 { (0,0,0) } else {
                hsl2rgb(i as f64 / PX_INTENSITY_MAX as f64, 0.9, h as f64 / PX_HUE_MAX as f64)
            };
            h += 1;
        }
        i += 1;
    }
    lut
}

fn emit(name: &str, lut: &[(u8,u8,u8); PALETTE_LEN], first: bool) {
    if !first { print!(","); }
    print!("\"{}\":\"", name);
    for (r,g,b) in lut.iter() { print!("{:02x}{:02x}{:02x}", r, g, b); }
    print!("\"");
}

fn main() {
    print!("{{\n");
    emit("exp", &gen_exp(), true); println!();
    emit("linear", &gen_linear(), false); println!();
    emit("dim", &gen_dim(), false); println!();
    emit("gray", &gen_gray(), false); println!();
    emit("invGray", &gen_inv_gray(), false); println!();
    emit("inferno", &gen_inferno(), false); println!();
    emit("hueswap", &gen_hueswap(), false); println!();
    println!("}}");
}

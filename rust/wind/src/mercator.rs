//! Web Mercator inverse projection matching Leaflet's EPSG:3857 `unproject`.
//!
//! World pixel coordinates at zoom `z`: `scale = 256 * 2^z`.
//! `lng = wx / scale * 360 - 180`
//! `lat = atan(sinh(PI * (1 - 2 * wy / scale))) * 180 / PI`

pub fn scale_for_zoom(zoom: f64) -> f64 {
    256.0 * (2.0_f64).powf(zoom)
}

/// Convert a world pixel (at `scale`) to `(lat, lng)` in degrees.
pub fn unproject(wx: f64, wy: f64, scale: f64) -> (f32, f32) {
    let lng = wx / scale * 360.0 - 180.0;
    let n = std::f64::consts::PI * (1.0 - 2.0 * wy / scale);
    let lat = n.sinh().atan() * 180.0 / std::f64::consts::PI;
    (lat as f32, lng as f32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zoom0_center_is_null_island() {
        let s = scale_for_zoom(0.0);
        let (lat, lng) = unproject(s / 2.0, s / 2.0, s);
        assert!(lat.abs() < 1e-6, "lat {lat}");
        assert!(lng.abs() < 1e-6, "lng {lng}");
    }

    #[test]
    fn corners_match_leaflet() {
        let s = scale_for_zoom(0.0);
        let (lat, lng) = unproject(0.0, 0.0, s);
        assert!((lat - 85.05112878).abs() < 1e-4, "lat {lat}");
        assert!((lng + 180.0).abs() < 1e-5, "lng {lng}");
        let (lat, lng) = unproject(s, s, s);
        assert!((lat + 85.05112878).abs() < 1e-4, "lat {lat}");
        assert!((lng - 180.0).abs() < 1e-5, "lng {lng}");
    }

    #[test]
    fn zoom7_lisbon() {
        // Leaflet: L.CRS.EPSG3857.latLngToPoint(L.latLng(38.7223, -9.1393), 7)
        // world x = scale*(lng+180)/360, world y = scale*(0.5 - ln(tan(pi/4+lat/2))/(2pi))
        let z = 7.0;
        let s = scale_for_zoom(z);
        let lat = 38.7223_f64;
        let lng = -9.1393_f64;
        let wx = s * (lng + 180.0) / 360.0;
        let wy = s * (0.5 - (std::f64::consts::FRAC_PI_4 + lat.to_radians() / 2.0).tan().ln()
            / (2.0 * std::f64::consts::PI));
        let (la, lo) = unproject(wx, wy, s);
        assert!((la - lat as f32).abs() < 1e-3, "lat {la}");
        assert!((lo - lng as f32).abs() < 1e-3, "lng {lo}");
    }
}

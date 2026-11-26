const UBICACIONES_CONOCIDAS = [
  { ciudad: 'Mérida', pais: 'México', lat: 20.9674, lng: -89.5926 },
  { ciudad: 'Guadalajara', pais: 'México', lat: 20.6597, lng: -103.3496 },
  { ciudad: 'Ciudad de México', pais: 'México', aliasCiudad: ['CDMX', 'Distrito Federal', 'Mexico City'], lat: 19.4326, lng: -99.1332 },
  { ciudad: 'Monterrey', pais: 'México', lat: 25.6866, lng: -100.3161 },
  { ciudad: 'Puebla', pais: 'México', lat: 19.0414, lng: -98.2063 },
  { ciudad: 'Querétaro', pais: 'México', lat: 20.5888, lng: -100.3899 },
  { ciudad: 'Cancún', pais: 'México', lat: 21.1619, lng: -86.8515 },
  { ciudad: 'Tijuana', pais: 'México', lat: 32.5149, lng: -117.0382 },
  { ciudad: 'León', pais: 'México', lat: 21.1221, lng: -101.6826 },
  { ciudad: 'Oaxaca', pais: 'México', lat: 17.0732, lng: -96.7266 },
  { ciudad: 'Veracruz', pais: 'México', lat: 19.1738, lng: -96.1342 },
  { ciudad: 'Toluca', pais: 'México', lat: 19.2826, lng: -99.6557 },
  { ciudad: 'Campeche', pais: 'México', lat: 19.8301, lng: -90.5349 },
  { ciudad: 'Chihuahua', pais: 'México', lat: 28.6353, lng: -106.0889 },
  { ciudad: 'Villahermosa', pais: 'México', lat: 17.9895, lng: -92.9475 },
  { ciudad: 'Lima', pais: 'Perú', lat: -12.0464, lng: -77.0428 },
  { ciudad: 'Madrid', pais: 'España', aliasPais: ['Spain'], lat: 40.4168, lng: -3.7038 },
  { ciudad: 'Buenos Aires', pais: 'Argentina', lat: -34.6037, lng: -58.3816 },
  { ciudad: 'Santiago', pais: 'Chile', lat: -33.4489, lng: -70.6693 },
  { ciudad: 'Bogotá', pais: 'Colombia', lat: 4.711, lng: -74.0721 },
  { ciudad: 'Houston', pais: 'Estados Unidos', aliasPais: ['United States', 'USA', 'US'], lat: 29.7604, lng: -95.3698 },
  { ciudad: 'Los Ángeles', pais: 'Estados Unidos', lat: 34.0522, lng: -118.2437 }
];

function normalizarUbicacion(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function resolverCoordenadas(ciudad, pais) {
  const ciudadNormalizada = normalizarUbicacion(ciudad);
  if (!ciudadNormalizada) return null;

  const coincidencias = UBICACIONES_CONOCIDAS.filter(ubicacion => {
    const nombres = [ubicacion.ciudad, ...(ubicacion.aliasCiudad || [])];
    return nombres.some(nombre => normalizarUbicacion(nombre) === ciudadNormalizada);
  });

  const paisNormalizado = normalizarUbicacion(pais);
  let ubicacion;

  if (paisNormalizado) {
    ubicacion = coincidencias.find(item => {
      const paises = [item.pais, ...(item.aliasPais || [])];
      return paises.some(nombre => normalizarUbicacion(nombre) === paisNormalizado);
    });
  } else if (coincidencias.length === 1) {
    [ubicacion] = coincidencias;
  }

  if (!ubicacion) return null;

  return {
    ciudad: ubicacion.ciudad,
    pais: ubicacion.pais,
    lat: ubicacion.lat,
    lng: ubicacion.lng
  };
}

module.exports = { resolverCoordenadas };

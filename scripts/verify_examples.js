const fs = require('fs');
const inter = JSON.parse(fs.readFileSync('data/depurados/interacciones_validas.json'));
const conUbi = inter.filter(i => i.ubicacion);
const sinUbi = inter.filter(i => !i.ubicacion);

console.log('Total interacciones validas:', inter.length);
console.log('Con ubicacion:', conUbi.length, 'Ejemplo ID:', conUbi[0]?._id, 'Usuario:', conUbi[0]?.id_usuario);
console.log('Sin ubicacion (consentimiento no):', sinUbi.length, 'Ejemplo ID:', sinUbi[0]?._id, 'Usuario:', sinUbi[0]?.id_usuario);
console.log('\nDocumento SIN ubicacion:');
console.log(JSON.stringify(sinUbi[0], null, 2));

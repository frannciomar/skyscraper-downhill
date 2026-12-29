// Cópia viva das coordenadas da folha de placas. tex.js importa 'three', que não existe dentro do Worker da geometria:
// quem monta a fase entrega a tabela com setSigns(SIGN) antes de construir.
export const SIGN = {};
export const setSigns = (table) => Object.assign(SIGN, table);

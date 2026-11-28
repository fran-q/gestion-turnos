// ============================================================
// crearUsuarioPrueba.js
// Script suelto para dejar cargada la cuenta de administrador si
// se reimporta la base desde cero. Se corre a mano con:
//     node backend/scripts/crearUsuarioPrueba.js
//
// El email y la contrasena se leen de backend/.env, que no se sube
// al repositorio: TEST_ADMIN_EMAIL y TEST_ADMIN_PASS.
// ============================================================

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const db = require('../config/database');
const bcrypt = require('bcryptjs');


// Si la cuenta ya existe no hace nada, así se puede correr varias veces
async function crearUsuarioPrueba() {
    const email = process.env.TEST_ADMIN_EMAIL;
    const password = process.env.TEST_ADMIN_PASS;

    if (!email || !password) {
        console.log('Faltan TEST_ADMIN_EMAIL y TEST_ADMIN_PASS en backend/.env');
        await db.end();
        return;
    }

    try {
        const [usuarios] = await db.execute(
            'SELECT id_usuario FROM usuario WHERE email = ?',
            [email]
        );

        if (usuarios.length > 0) {
            console.log('El usuario de prueba ya existe.');
            return;
        }

        // Nunca se guarda la contraseña en claro
        const passwordHash = await bcrypt.hash(password, 10);

        // id_rol 1 = ADMIN
        await db.execute(
            `INSERT INTO usuario (email, password_hash, id_rol, activo)
             VALUES (?, ?, ?, ?)`,
            [email, passwordHash, 1, 1]
        );

        // No se imprime la contrasena: ya esta en el .env
        console.log('Usuario de prueba creado correctamente.');
        console.log('Email:', email);

    } catch (error) {
        console.error('Error al crear el usuario:', error.message);

    } finally {
        // Cierra el pool para que el proceso termine
        await db.end();
    }
}


crearUsuarioPrueba();

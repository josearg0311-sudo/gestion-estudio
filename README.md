# Gestión del estudio

Página web para administrar un estudio jurídico: casos, clientes, agenda, cobros, documentos y modelos de escritos.

- Se entra con una cuenta (correo y clave) creada con un código de invitación.
- Los datos se guardan en Supabase y viajan cifrados desde el navegador con la contraseña del estudio. En este repositorio no hay datos ni secretos: la llave de `nube.js` es la pública del proyecto.
- `app.js` es la página, `nube.js` las cuentas y la sincronización, `nube/` la base de datos y la función que crea cuentas.
- Al cambiar archivos de `img/`, `lib/` o `iconos/`, sube el número de versión en `sw.js`.

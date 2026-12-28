# Acceso con cuenta y persistencia en Firestore

## Purpose

Permite acceder a las ofertas guardadas en Firestore desde una cuenta de Google o trabajar en local como invitado, sin mezclar ambos conjuntos de datos.

## Requirements

### Requirement: Elección inicial de acceso

Sin una sesión restaurada, el sistema SHALL mostrar el acceso con Google y la opción de continuar como invitado antes de mostrar el espacio de trabajo.

#### Scenario: Continuar como invitado

- **WHEN** el usuario elige continuar como invitado
- **THEN** puede crear, editar, comparar, importar y exportar ofertas con almacenamiento local y sin conexión

#### Scenario: Cancelar o fallar el inicio de sesión

- **WHEN** el inicio de sesión no se completa
- **THEN** se conservan las ofertas de invitado y se muestra un aviso comprensible

### Requirement: Las ofertas de cuenta proceden de Firestore

El sistema SHALL leer las ofertas de la cuenta desde Firestore y descartar las ofertas de invitado y sus copias locales al autenticarse, sin transferirlas ni combinarlas.

#### Scenario: Acceder a una cuenta con o sin ofertas

- **WHEN** se autentica o se restaura una cuenta
- **THEN** se muestran únicamente las ofertas devueltas por Firestore, incluso cuando la cuenta está vacía; el espacio de trabajo se identifica como sesión iniciada

#### Scenario: No se pueden cargar los datos de la cuenta

- **WHEN** falla la lectura de Firestore
- **THEN** se informa del problema y se puede volver a cargar sin mostrar datos locales ni permitir ediciones

### Requirement: Aislamiento y validación de datos por usuario

El sistema SHALL permitir a cada usuario autenticado leer, crear, actualizar y borrar únicamente documentos de sus propias ofertas. Las reglas SHALL validar el esquema y los campos de los documentos al escribir; el repositorio SHALL validar los documentos al recomponerlos y rechazar registros malformados.

El almacenamiento SHALL separar los campos comunes y los elementos repetibles en documentos raíz y subcolecciones bajo `users/{uid}/mortgages/{mortgageId}`. Los índices SHALL preservar el orden y cada guardado SHALL activar una generación completa de forma atómica y limpiar las anteriores. Cada documento SHALL cumplir un esquema cerrado, tener nombres de hasta 200 caracteres y respetar el máximo de 1 MiB de Firestore. El repositorio SHALL rechazar ofertas recompuestas que superen 8 escenarios, 16 bonificaciones o 32 amortizaciones por escenario, o 20 tramos por cada tipo de comisión.

#### Scenario: Guardar una oferta con sesión activa

- **WHEN** un usuario autenticado guarda una oferta válida
- **THEN** se guardan los datos de entrada, no los resultados calculados; la siguiente sesión del mismo usuario verá el cambio

#### Scenario: Usuario intenta acceder a datos ajenos o sin sesión

- **WHEN** una petición no autenticada o con un UID distinto intenta leer o modificar una oferta
- **THEN** se deniega la operación sin revelar el contenido del documento

### Requirement: Confirmación de acciones y errores de formulario

El sistema SHALL mostrar la validación junto al campo o la acción correspondiente. Los avisos globales SHALL aparecer brevemente en la parte superior, separados del encabezado.

#### Scenario: Firestore rechaza un cambio

- **WHEN** Firestore no confirma una operación
- **THEN** el espacio de trabajo conserva los datos previamente guardados y muestra un aviso de error, sin confirmar el cambio como guardado

### Requirement: Identificación y cierre de sesión

El sistema SHALL mostrar el nombre disponible de la cuenta autenticada o una identificación genérica sin mostrar el correo electrónico.

#### Scenario: Cerrar sesión

- **WHEN** el usuario cierra sesión
- **THEN** la aplicación limpia la vista y vuelve a la pantalla de acceso sin eliminar las ofertas de Firestore ni las preferencias del dispositivo

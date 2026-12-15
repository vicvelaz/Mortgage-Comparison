# cloud-sync Specification

## Purpose

Permite que cada usuario sincronice sus ofertas de hipoteca entre dispositivos mediante una cuenta, sin perder el modo local ni exponer sus datos a otros usuarios.

## Requirements

### Requirement: Uso como invitado y acceso opcional con cuenta

El sistema SHALL ofrecer un modo invitado que no requiere registro ni conexión a Internet, además de permitir autenticación Google opcional para sincronizar ofertas.

#### Scenario: Usar todas las funciones como invitado sin conexión

- **WHEN** el usuario abre la aplicación sin una sesión autenticada y sin conexión a Internet
- **THEN** puede crear, editar, comparar, importar y exportar ofertas, y estas se guardan en el almacenamiento local v2 como en el uso actual

#### Scenario: Cancelar o fallar el inicio de sesión

- **WHEN** el inicio de sesión no se completa
- **THEN** la sesión permanece cerrada, los datos locales se conservan y se muestra un aviso comprensible

### Requirement: Aislamiento y validación de datos por usuario

El sistema SHALL permitir a cada usuario autenticado leer, crear, actualizar y borrar únicamente documentos de sus propias ofertas. Las reglas SHALL validar el esquema y los campos de los documentos al escribir; el repositorio SHALL validar los documentos al recomponerlos y rechazar registros malformados.

El almacenamiento SHALL separar los campos comunes de la oferta y sus elementos repetibles en documentos raíz y subcolecciones bajo `users/{uid}/mortgages/{mortgageId}`. Cada documento hijo SHALL guardar su índice y generación para preservar el orden v2 y evitar lecturas parciales. Un guardado SHALL activar una generación completa de forma atómica y SHALL limpiar después las generaciones anteriores. Cada documento SHALL cumplir un esquema cerrado, tener nombres de hasta 200 caracteres y respetar el máximo de 1 MiB de Firestore. El repositorio SHALL rechazar ofertas recompuestas que superen 8 escenarios, 16 bonificaciones o 32 amortizaciones por escenario, o 20 tramos por cada tipo de comisión.

#### Scenario: Usuario accede a sus ofertas

- **WHEN** una petición autenticada opera en el documento raíz o una subcolección de `users/{uid}/mortgages/{mortgageId}` donde `uid` coincide con la identidad de la sesión
- **THEN** la identidad propietaria limita el acceso; la escritura se permite solo si cumple el esquema cerrado correspondiente y los límites de campos y tamaño, y una lectura malformada se rechaza al recomponerla

#### Scenario: Usuario intenta acceder a datos ajenos o sin sesión

- **WHEN** una petición no autenticada o con un UID distinto intenta leer o modificar una oferta
- **THEN** la operación se deniega y no revela el contenido del documento

### Requirement: Sincronización de ofertas y caché local

El sistema SHALL sincronizar las ofertas v2 autenticadas entre dispositivos, conservar una copia local y mantener disponibles las funciones locales cuando la red o Firebase no estén disponibles.

#### Scenario: Guardar una oferta con sesión activa

- **WHEN** el usuario crea o edita una oferta mientras está autenticado y conectado
- **THEN** los datos de entrada v2 se guardan en la nube y en la caché local, y el cambio aparece en la siguiente sesión de ese usuario en otro dispositivo

#### Scenario: Cambios locales sin conexión

- **WHEN** el usuario modifica o elimina una oferta sin conexión
- **THEN** la aplicación conserva el cambio local, informa de que la sincronización está pendiente y lo sincroniza al recuperar la conexión

#### Scenario: No guardar resultados calculados

- **WHEN** una oferta se sincroniza
- **THEN** se transfieren sus datos de entrada y escenarios, pero no los cuadros de amortización ni los resultados calculados

### Requirement: Conciliación al vincular datos locales

El sistema SHALL ofrecer una conciliación de ofertas locales y remotas antes de aplicar cambios que puedan reemplazar datos. En cualquier acceso a una cuenta, si quedan ofertas de invitado en el dispositivo, SHALL solicitar confirmación antes de transferirlas o descartarlas. Si no quedan ofertas de invitado, SHALL cargar las ofertas de la cuenta normalmente. El sistema SHALL conservar las ofertas locales salvo descarte explícito o cierre de sesión.

#### Scenario: Transferir ofertas de invitado al registrarse

- **WHEN** un invitado que guardó ofertas localmente, incluso sin conexión, se registra o inicia sesión con Google y confirma la transferencia cuando vuelve a estar conectado
- **THEN** las ofertas locales se guardan en su cuenta y se conserva la copia local

#### Scenario: Ofertas locales y remotas coincidentes

- **WHEN** la cuenta ya contiene ofertas y la conciliación combina los datos de invitado con los remotos
- **THEN** combina las ofertas que solo existen en un origen y, para identificadores iguales, conserva la versión con `updatedAt` más reciente; en caso de empate, conserva la versión remota, sin borrar la copia local

#### Scenario: Usuario aplaza la conciliación

- **WHEN** el usuario aplaza la carga o combinación inicial
- **THEN** las versiones locales y remotas permanecen intactas y no se inicia una sincronización que pueda sobrescribirlas

#### Scenario: Usuario descarta las ofertas de invitado

- **WHEN** el usuario elige descartar el contenido de invitado y usar su cuenta
- **THEN** se eliminan las ofertas de invitado y sus copias locales, no se transfieren a la nube y se muestran únicamente las ofertas de la cuenta, incluso si está vacía

#### Scenario: Acceso posterior a una cuenta vinculada

- **WHEN** el usuario inicia sesión con una cuenta ya vinculada y hay ofertas de invitado en el dispositivo
- **THEN** se solicita la conciliación antes de transferir datos o iniciar una sincronización que pueda sobrescribirlos; aplazarla conserva intactas las ofertas locales y remotas, y cancelarla cierra la sesión sin modificar ninguna de las dos

#### Scenario: No se pueden cargar los datos de la cuenta

- **WHEN** en un acceso posterior no se pueden cargar los datos de la cuenta ni recuperar su caché válida
- **THEN** se informa del problema y se conservan las ofertas de invitado sin borrarlas

#### Scenario: Cambios de cuenta pendientes sin conexión

- **WHEN** el usuario vuelve a acceder a su cuenta y existen cambios de esa cuenta pendientes de sincronización
- **THEN** esos cambios se conservan y se reintentan sin confundirlos con las ofertas de invitado

### Requirement: Aviso visible para la conciliación

El sistema SHALL mostrar la solicitud de conciliación y sus instrucciones en un diálogo o banner superpuesto al contenido, con una opción para ocultarlo o aplazarlo sin transferir ni borrar datos.

#### Scenario: Hay ofertas de invitado que conciliar

- **WHEN** la vinculación inicial requiere decidir cómo combinar las ofertas de invitado y de la cuenta
- **THEN** se muestra un aviso superpuesto visible con las opciones de combinar, aplazar y cancelar el inicio de sesión

#### Scenario: Ocultar el aviso

- **WHEN** el usuario oculta o aplaza el aviso de conciliación
- **THEN** no se transfieren ni borran ofertas y el usuario puede volver a solicitar la conciliación

### Requirement: Nombre de la cuenta autenticada

El sistema SHALL mostrar el nombre o apodo disponible de la cuenta autenticada en lugar de su correo electrónico.

#### Scenario: Cuenta con nombre

- **WHEN** el usuario inicia sesión y su cuenta proporciona un nombre o apodo
- **THEN** la interfaz muestra ese nombre o apodo y no el correo electrónico

#### Scenario: Cuenta sin nombre

- **WHEN** la cuenta no proporciona un nombre ni apodo
- **THEN** la interfaz utiliza una identificación genérica sin mostrar el correo electrónico

### Requirement: Avisos de estado de sincronización

El sistema SHALL mostrar el estado de sincronización y los cambios pendientes en avisos tipo toast separados del encabezado.

#### Scenario: Cuenta sincronizada

- **WHEN** la cuenta termina de sincronizarse
- **THEN** se muestra el aviso «Cuenta sincronizada» en un toast, no en el encabezado

#### Scenario: Cambios pendientes

- **WHEN** hay cambios de la cuenta pendientes de sincronización
- **THEN** se informa mediante un toast separado del encabezado

### Requirement: Cierre de sesión seguro

El sistema SHALL dejar de acceder a la cuenta al cerrar sesión y eliminar los datos locales de hipotecas, incluidas las copias de seguridad, las cachés de cuentas y las operaciones pendientes. No SHALL eliminar datos remotos ni preferencias ajenas a las hipotecas.

#### Scenario: Cerrar sesión

- **WHEN** el usuario cierra sesión
- **THEN** la aplicación detiene la sincronización, limpia la vista y elimina los datos locales de hipotecas; una operación en curso no vuelve a crear la cola local al finalizar

# contracted-mortgage-tracking Specification

## Purpose

Permite seguir una hipoteca contratada, distinguir las previsiones de los pagos reales y consultar la evolución de sus costes.

## Requirements

### Requirement: Hipotecas contratadas

El sistema SHALL permitir marcar hipotecas como contratadas y mostrarlas en una vista propia accesible desde la navegación lateral. «Favorita» y «contratada» SHALL representar un único estado, no dos estados independientes.

Cada hipoteca contratada SHALL identificar un único escenario contratado, distinto de sus escenarios de comparación.

#### Scenario: Marcar una hipoteca

- **WHEN** el usuario marca una hipoteca como contratada
- **THEN** la hipoteca aparece en el listado de seguimiento contratado

#### Scenario: Varias hipotecas contratadas

- **WHEN** el usuario marca varias hipotecas como contratadas
- **THEN** todas aparecen en el listado de seguimiento

### Requirement: Protección de condiciones contractuales

El sistema SHALL impedir editar el capital, el plazo, la modalidad y el tipo de interés, las comisiones de cancelación y las fechas del contrato de una hipoteca contratada. SHALL permitir editar sus datos descriptivos y configuración de seguimiento, y duplicar la oferta para modificar la copia y marcarla como contratada.

#### Scenario: Modificar condiciones pactadas

- **WHEN** el usuario intenta editar una condición contractual bloqueada de una hipoteca contratada
- **THEN** no puede modificarla en la hipoteca original

#### Scenario: Duplicar una oferta contratada

- **WHEN** el usuario duplica una oferta contratada, modifica sus condiciones en la copia y la marca como contratada
- **THEN** la copia aparece en el seguimiento y la oferta original conserva sus condiciones

### Requirement: Fecha de firma para el seguimiento

El seguimiento SHALL registrar la fecha real de firma y la fecha de la primera cuota en lugar de usar una fecha estimada. El mes 1 SHALL corresponder al mes natural de la primera cuota y el sistema SHALL mostrar las fechas reales correspondientes a los meses al elegir intervalos de bonificación.

#### Scenario: Seleccionar un intervalo de bonificación

- **WHEN** el usuario configura los meses de una bonificación para una hipoteca contratada con fecha de firma
- **THEN** puede identificar las fechas reales correspondientes a los meses seleccionados

### Requirement: Intervalos de activación de bonificaciones

El sistema SHALL permitir modificar las bonificaciones de una hipoteca contratada y definir más de un intervalo inclusivo de meses para cada una. Cada bonificación SHALL poder indicar si su coste se prorratea mensualmente.

#### Scenario: Bonificación con dos intervalos

- **WHEN** una bonificación está activa durante dos intervalos separados
- **THEN** su reducción y coste se aplican en los meses de esos intervalos y no en los meses intermedios

#### Scenario: Cambiar un intervalo

- **WHEN** el usuario modifica un intervalo de una bonificación
- **THEN** los resultados afectados se recalculan con la nueva configuración

### Requirement: Coste prorrateado de bonificaciones

El sistema SHALL permitir elegir si el coste de las bonificaciones se prorratea mensualmente. Si se prorratea, SHALL desglosarlo como gasto en los gráficos mensuales y anuales.

#### Scenario: Gasto prorrateado

- **WHEN** el usuario activa el prorrateo de una bonificación con coste
- **THEN** sus gastos mensuales se distinguen del capital ordinario, intereses y amortización extra en los gráficos

### Requirement: Coste de bonificaciones no prorrateado

Cuando el coste no se prorratea, el sistema SHALL acumular en el coste total el coste proporcional a los meses activos, no asignarlo a mensualidades ni incluirlo en la TAE y SHALL indicar explícitamente esta exclusión.

#### Scenario: Gasto sin prorratear

- **WHEN** una bonificación tiene un coste que no se prorratea
- **THEN** el coste aparece en el total, no aparece distribuido entre meses y la interfaz advierte que queda excluido de la TAE

### Requirement: Calendario mensual simplificado

El calendario de una hipoteca contratada SHALL ocultar por defecto las columnas de porcentaje de intereses, porcentaje de capital y comisiones, y SHALL ofrecer una columna de acciones para cada mes.

#### Scenario: Abrir el calendario

- **WHEN** el usuario abre el calendario mensual del seguimiento
- **THEN** ve las acciones de cada mes sin las tres columnas ocultas por defecto

### Requirement: Añadir amortización desde el calendario

El sistema SHALL permitir añadir una amortización desde la acción del mes mediante un formulario emergente y recalcular los valores afectados al guardar una amortización válida.

#### Scenario: Añadir amortización válida

- **WHEN** el usuario abre la acción de añadir del mes 12 y guarda una amortización válida
- **THEN** la amortización se aplica al mes 12 y el calendario y los resultados se actualizan

#### Scenario: Importe inválido

- **WHEN** el usuario intenta guardar una amortización inválida desde el calendario
- **THEN** el sistema informa del motivo y no la guarda

### Requirement: Detalle mensual

El sistema SHALL ofrecer una acción que abra un diálogo con toda la información disponible del mes, incluidos porcentajes y comisiones ocultos en la tabla simplificada.

#### Scenario: Consultar un mes

- **WHEN** el usuario abre los detalles de un mes
- **THEN** puede consultar su cuota, intereses, capital, porcentajes, amortizaciones y comisiones

### Requirement: Fin de amortización periódica

El sistema SHALL permitir indicar un mes final opcional para una amortización periódica, que SHALL NOT aplicarse después de ese mes.

#### Scenario: Repetición con fin

- **WHEN** una amortización periódica tiene mes final 12
- **THEN** no se proyectan ocurrencias después del mes 12

### Requirement: Previsión de amortizaciones periódicas

El sistema SHALL mostrar las ocurrencias previstas de amortizaciones periódicas en el calendario y los gráficos, distinguiéndolas de las verificadas.

#### Scenario: Ocurrencia pendiente

- **WHEN** corresponde una amortización periódica a un mes que aún no se ha verificado
- **THEN** su importe previsto es visible en el calendario y los gráficos como pendiente, no como realizado

### Requirement: Verificación mensual de amortizaciones periódicas

El sistema SHALL permitir verificar desde la fila mensual las amortizaciones periódicas aplicables mediante un diálogo que precargue el importe previsto y permita confirmarlo o modificarlo.

#### Scenario: Confirmar el importe previsto

- **WHEN** el usuario confirma una amortización periódica prevista de 200 € sin modificarla
- **THEN** la ocurrencia queda verificada por 200 €

#### Scenario: Registrar un importe distinto

- **WHEN** el usuario modifica los 200 € previstos y guarda el importe real de la ocurrencia
- **THEN** se registra ese importe para el mes y se actualizan los valores afectados

#### Scenario: Varias amortizaciones aplicables

- **WHEN** varias amortizaciones periódicas son aplicables al mismo mes
- **THEN** el diálogo permite identificar y verificar cada una de ellas con su importe previsto

### Requirement: Revalidación de meses posteriores

El sistema SHALL recalcular los valores posteriores cuando se modifica una amortización verificada y SHALL conservar el importe registrado, pero marcar como pendientes de nueva validación las verificaciones de meses posteriores. Una verificación pendiente SHALL seguir visible, pero no SHALL contarse como verificada hasta que se confirme de nuevo.

#### Scenario: Corregir el mes 10

- **WHEN** hay amortizaciones verificadas hasta el mes 12 y el usuario modifica la verificación del mes 10
- **THEN** se recalculan los valores posteriores y las verificaciones de los meses 11 y 12 quedan pendientes de nueva validación

### Requirement: Amortización periódica por esfuerzo

El sistema SHALL permitir configurar una amortización periódica por esfuerzo con un importe mensual objetivo. En cada ocurrencia SHALL calcular el extra a partir de la diferencia con la cuota ordinaria e incluir la comisión de esa ocurrencia dentro del límite de esfuerzo. Otras amortizaciones y la cantidad mensual dedicada SHALL conservar su comportamiento independiente.

#### Scenario: Esfuerzo sin comisión

- **WHEN** el esfuerzo es de 600 €, la cuota ordinaria del mes es de 500 € y no hay comisión
- **THEN** la amortización prevista para ese mes es de 100 €

#### Scenario: Cuota inferior en un mes posterior

- **WHEN** la cuota ordinaria disminuye en una ocurrencia posterior y el esfuerzo no cambia
- **THEN** se recalcula la amortización prevista según la cuota de ese mes

#### Scenario: Comisión dentro del esfuerzo

- **WHEN** la cuota es de 500 €, el esfuerzo es de 600 € y la amortización tiene comisión
- **THEN** la cuota, la amortización y su comisión no superan en conjunto los 600 €

#### Scenario: Cuota igual o superior al esfuerzo

- **WHEN** la cuota ordinaria es igual o superior al esfuerzo configurado
- **THEN** no se prevé amortización extra por esfuerzo ese mes

### Requirement: Conservación de los datos de seguimiento

El sistema SHALL conservar el estado contratado, su configuración y las amortizaciones verificadas al guardar, recargar, exportar, importar y sincronizar, sin alterar los resultados anteriores de las ofertas sin seguimiento.

#### Scenario: Recuperar seguimiento

- **WHEN** el usuario guarda y vuelve a cargar o importa una hipoteca con seguimiento
- **THEN** recupera su estado, configuración y verificaciones

#### Scenario: Ofertas existentes

- **WHEN** se cargan ofertas existentes sin seguimiento contratado
- **THEN** siguen disponibles y sus resultados de simulación se conservan

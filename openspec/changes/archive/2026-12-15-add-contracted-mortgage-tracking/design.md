# Diseño

## Contexto

Véase `proposal.md` para la motivación y las especificaciones del cambio para los requisitos. El espacio de trabajo concentra hoy las vistas en `Workspace`; `Mortgage` contiene escenarios y el motor de `mortgage-calculator.ts` genera una previsión mensual con importes redondeados a céntimos. La persistencia local/exportación usa sobres JSON v2 y Firebase normaliza hipotecas, escenarios, bonificaciones, amortizaciones y comisiones en documentos y subcolecciones sujetos a reglas estrictas.

## Objetivos / No objetivos

**Objetivos:**
- Añadir seguimiento contratado sin cambiar los resultados ni el flujo de las ofertas existentes.
- Mantener separadas las condiciones del contrato, la previsión y las verificaciones reales.
- Conservar seguimiento en el almacenamiento local, importación/exportación y sincronización de cuenta.

**No objetivos:**
- Cambiar la fórmula de amortización francesa ni simular revisiones futuras de tipos variables.
- Imponer el límite del modo «por esfuerzo» a otros extras o a la cantidad mensual dedicada.
- Añadir dependencias o sustituir la arquitectura actual de vistas.

## Decisiones

- **Contrato asociado a un escenario:** guardar en la hipoteca un registro de seguimiento con el identificador de un único escenario contratado, fecha de firma y fecha de primera cuota. El mes 1 es el mes natural de la primera cuota; las etiquetas mensuales se derivan de esa fecha. Mientras el registro exista, bloquear capital, plazo, modalidad y tipo de interés, comisiones de cancelación y fechas del contrato. Los datos descriptivos y la configuración de seguimiento siguen siendo editables. Duplicar crea una hipoteca independiente con identificadores nuevos y sin verificaciones heredadas; la original no cambia.
- **Seguimiento separado de la previsión:** conservar las amortizaciones configuradas como previsión y guardar cada ocurrencia verificada por pareja (amortización, mes), con importe real y estado. Al corregir un mes, las verificaciones posteriores conservan sus importes, pasan a pendientes y dejan de contar como verificadas hasta su reconfirmación. El calendario distingue lo previsto, confirmado y pendiente de reconfirmación.
- **Bonificaciones por intervalos:** representar cada bonificación con una lista de intervalos inclusivos de meses. Mantener compatibilidad con los campos actuales `startMonth`/`endMonth`, interpretándolos como un intervalo al leer datos antiguos. El prorrateo se configura por bonificación; su coste anual se calcula como coste anual / 12 por cada mes activo. Si no se prorratea, se acumula el mismo coste de los meses activos solo en el total, sin asignarlo a filas o barras mensuales y sin incorporarlo a los flujos usados para la TAE.
- **Modo periódico por esfuerzo:** reutilizar el importe de la amortización como objetivo mensual solo cuando el modo periódico sea «por esfuerzo». Calcular el extra en céntimos a partir de la diferencia entre el objetivo y la cuota ordinaria, descontando la comisión parcial para que cuota + extra + comisión de esa ocurrencia no supere el objetivo. Si la cuota iguala o supera el objetivo, el extra es cero. Las demás amortizaciones y la cantidad mensual dedicada conservan su comportamiento aditivo existente y no quedan sujetas a ese límite.
- **Evolución del cálculo:** enriquecer las filas del calendario y el desglose de pagos con los costes prorrateados y el estado de las ocurrencias, sin mezclar costes total-only con flujos mensuales ni alterar cálculos de escenarios no contratados. Mantener todos los importes monetarios y comparaciones en céntimos.
- **Compatibilidad y sincronización:** emitir un nuevo formato JSON versionado que acepte versiones 1 y 2 al importar y mantenga los datos opcionales de seguimiento en las versiones nuevas. Extender la normalización de Firebase y sus reglas para el registro contractual y las verificaciones; conservar los documentos antiguos y el orden de escritura por generación.
- **Navegación accesible:** ampliar el estado de vista existente con la vista contratada y el colapso de la barra lateral; los iconos conservan nombres accesibles tanto expandida como colapsada.

## Riesgos / Trade-offs

- [Los datos reales obsoletos podrían confundirse con confirmaciones vigentes] → conservar el importe y mostrar explícitamente el estado pendiente; excluirlo de los valores verificados hasta reconfirmarlo.
- [Ampliar el formato de nube puede romper escrituras existentes si solo cambia el cliente] → actualizar serialización/deserialización, límites y reglas Firestore junto con pruebas de ida y vuelta.
- [Los costes no prorrateados ya no forman parte de los flujos de la TAE] → mantenerlos en el coste total y señalar expresamente su exclusión en la interfaz.
- [Los extras independientes pueden hacer que el desembolso total exceda el objetivo por esfuerzo] → comunicar que el límite cubre únicamente cuota, extra por esfuerzo y comisión de esa ocurrencia.

## Plan de migración

1. Añadir campos opcionales al modelo y ampliar el lector para convertir los formatos existentes sin seguimiento; conservar el comportamiento actual de hipotecas y escenarios antiguos.
2. Escribir el nuevo formato en local y exportación, y sincronizar las propiedades nuevas mediante las colecciones/documentos existentes y reglas actualizadas.
3. En caso de reversión del cliente, los datos nuevos permanecen en el JSON o en los documentos remotos; una versión anterior puede no mostrarlos. No borrar ni reescribir los datos originales durante la migración.

## Preguntas abiertas

Ninguna. Las decisiones de alcance pendientes de la propuesta se resolvieron antes de implementar.

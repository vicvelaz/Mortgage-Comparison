# Proposal

## Why

El comparador permite simular ofertas, pero no distingue las condiciones contratadas de las previsiones ni registra la evolución real de una hipoteca. El seguimiento debe permitir contrastar las amortizaciones previstas con las realizadas y consultar los costes vinculados con claridad.

## What Changes

- Marcar hipotecas como contratadas y acceder a ellas desde una nueva vista; proteger sus condiciones contractuales y permitir duplicar la oferta para crear una variante editable.
- Gestionar bonificaciones con varios intervalos basados en la fecha de firma y elegir entre mostrar su coste prorrateado mensualmente o solo en el total, con la correspondiente indicación en la TAE.
- Incorporar al calendario mensual acciones para añadir amortizaciones, consultar detalles y verificar las ocurrencias periódicas reales; actualizar los cálculos y dejar pendientes las validaciones posteriores cuando se corrija una anterior.
- Permitir una fecha de fin en las amortizaciones periódicas y una modalidad por esfuerzo que contemple las comisiones dentro del límite.
- Hacer colapsable la barra lateral y sustituir sus números por iconos identificativos accesibles.
- Conservar los datos y resultados existentes, y mantener el seguimiento disponible en los flujos locales y de cuenta sin perder información al cargar, exportar, importar o sincronizar.

## Capabilities

### New Capabilities

- `contracted-mortgage-tracking`: seguimiento de condiciones contratadas, bonificaciones y amortizaciones previstas y verificadas.
- `workspace-navigation`: navegación lateral colapsable y acceso identificable a las vistas.

### Modified Capabilities

- `payment-breakdown`: desglose gráfico de los costes de bonificación prorrateados en el seguimiento contratado.

## Impact

- Modelo, cálculo, validación y calendario de amortización; gráficos y formularios de hipotecas.
- Almacenamiento local, importación/exportación y sincronización de datos y reglas de la cuenta.
- Navegación del espacio de trabajo, accesibilidad y pruebas de regresión de cálculo.

## Open Questions

- Determinar qué campos contractuales concretos quedan bloqueados y cómo se elige el escenario contratado.
- Concretar cómo se conservan y presentan los importes verificados que pasan a estar pendientes tras corregir un mes anterior.
- Precisar la correspondencia entre fecha de firma y primer mes, y el tratamiento de los intervalos de bonificación y costes no prorrateados.
- Resolver la interacción entre varias amortizaciones y cantidades mensuales dedicadas en el mismo mes sin duplicar esfuerzo ni exceder el límite acordado.

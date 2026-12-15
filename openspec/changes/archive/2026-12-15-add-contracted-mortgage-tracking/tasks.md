# Tasks

## 1. Modelo y cálculos del dominio

- [x] 1.1 Extender el modelo y la validación para intervalos múltiples de bonificación, prorrateo, fin de amortización recurrente y modo por esfuerzo; verificar con pruebas de cálculo en céntimos, comisiones y valores de referencia existentes.
- [x] 1.2 Añadir el estado contractual y las ocurrencias verificadas por mes; recalcular previsiones tras correcciones conservando y marcando las verificaciones posteriores como pendientes; verificar con pruebas de escenarios confirmados, obsoletos y reconfirmados.

## 2. Persistencia y sincronización

- [x] 2.1 Versionar el formato local/exportado y ampliar carga, importación y validación para conservar seguimiento sin perder compatibilidad con versiones 1 y 2; verificar con pruebas de ida y vuelta y migración.
- [x] 2.2 Extender la serialización Firestore y sus reglas para el contrato y las verificaciones; verificar con pruebas del repositorio/sincronización y de reglas para datos válidos e inválidos.

## 3. Gestión de hipotecas contratadas

- [x] 3.1 Añadir selección de escenario contratado, fecha de firma y primera cuota, bloqueo de condiciones contractuales y duplicación independiente; verificar con pruebas de interfaz y guardar/recargar.
- [x] 3.2 Añadir edición de intervalos de bonificación y opción de coste prorrateado con fechas mensuales reales; verificar que los intervalos recalculan solo los meses afectados y que los costes total-only no entran en mensualidades ni TAE.
- [x] 3.3 Añadir la vista de seguimiento con calendario mensual, columnas simplificadas, detalle, alta de amortizaciones y verificación individual de ocurrencias periódicas; verificar validación, recálculo y distinción entre previsión, confirmado y pendiente.
- [x] 3.4 Ampliar los gráficos mensual/anual con los costes prorrateados de bonificación; verificar que las series y totales coinciden con las filas mensuales.
- [x] 3.5 Actualizar navegación lateral con vista contratada, control colapsable e iconos accesibles; verificar navegación y nombres accesibles en ambos estados.

## 4. Integración

- [x] 4.1 Ejecutar `npx ng test --watch=false` y `npx ng build --base-href=/Mortgage-Comparison/`; verificar que pasan las pruebas existentes y la compilación de producción.

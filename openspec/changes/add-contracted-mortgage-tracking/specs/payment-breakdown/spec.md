# Spec Delta

## MODIFIED Requirements

### Requirement: Gráfico de barras apiladas

El sistema SHALL mostrar un gráfico de barras apiladas con intereses, capital ordinario y amortización extra, con conmutador entre vista anual y mensual. En el seguimiento contratado SHALL incluir como serie diferenciada los gastos de bonificaciones que se prorratean mensualmente.

#### Scenario: Vista anual

- **WHEN** el usuario selecciona la vista anual
- **THEN** cada barra suma los 12 meses del año y el total coincide con la suma de las filas de la tabla

#### Scenario: Vista mensual

- **WHEN** el usuario selecciona la vista mensual
- **THEN** hay una barra por mes con los mismos valores que la tabla

#### Scenario: Gasto prorrateado de bonificación

- **WHEN** el usuario consulta el gráfico de una hipoteca contratada con gastos de bonificación prorrateados
- **THEN** el gráfico muestra esos gastos como serie separada en cada periodo y el total anual coincide con la suma mensual correspondiente

#### Scenario: Gasto de bonificación no prorrateado

- **WHEN** el usuario consulta el gráfico con gastos de bonificación no prorrateados
- **THEN** esos gastos no se asignan a las barras mensuales ni anuales

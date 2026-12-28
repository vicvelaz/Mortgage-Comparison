# MortgageComparison

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.2.2.

## Requirements

Angular 22 requires Node.js `^22.22.3`, `^24.15.0`, or `>=26.0.0`.

## Development server

Install the dependencies and start the local development server:

```bash
npm install
npm start
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

For interface changes, follow the [design rules and visual checklist](./AGENTS.md).

## Navegación y sesión

En escritorio, la barra lateral muestra el nombre y la foto de Google cuando hay
una sesión iniciada. Pulsa el bloque de identidad para contraer o expandir la barra.
Los controles para iniciar o cerrar sesión están en su parte inferior; en móvil
siguen disponibles arriba. El breadcrumb forma parte del contenido de la página,
sin una cabecera separada en escritorio.

## Importar y exportar ofertas

En la parte inferior de la barra lateral puedes exportar tus ofertas a JSON, importar
un archivo o descargar una plantilla de importación. En móvil, estas acciones están
en el menú **Datos**. La plantilla contiene una oferta de ejemplo: sustituye sus
valores por los tuyos y utiliza identificadores únicos para cada oferta y escenario.
Conserva `schemaVersion`, los nombres de los campos y las listas, aunque estén vacías.
El tipo de interés se expresa como porcentaje anual (por ejemplo, `3.1` para 3,1 %).
Importar un archivo sustituye las ofertas actuales después de pedir confirmación.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Deploying to GitHub Pages

The `Deploy to GitHub Pages` workflow deploys the app automatically when changes
are pushed to `main`. It uses Node.js 24 and builds with the repository's base
path, `/Mortgage-Comparison/`, and configures a fallback page so direct visits
and reloads on Angular routes such as `/Mortgage-Comparison/mortgages` work.

In the repository settings, go to **Settings → Pages** and set the build and
deployment source to **GitHub Actions**. After the workflow succeeds, the site
is available at <https://vicvelaz.github.io/Mortgage-Comparison/>.

To build locally for GitHub Pages, use:

```bash
npx ng build --base-href=/Mortgage-Comparison/
```

To enable Google sign-in and account storage in Firestore, create a Firebase
project and configure its public web settings and App Check site key in
[`src/app/core/firebase/firebase-config.ts`](src/app/core/firebase/firebase-config.ts).
The full developer setup, including authorized domains, Firestore rules, tests,
and deployment, is documented in [`docs/firebase-setup.md`](docs/firebase-setup.md).
The app remains local-only while the Firebase configuration is `null`.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.

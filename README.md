<p align="center">
  <img src="./public/favicon.svg" alt="Pafyro logo" width="80" height="80" />
</p>

<h1 align="center">Pafyro</h1>

<p align="center">
  Herramientas simples y rápidas para procesar archivos PDF, directamente en el navegador.<br/>
  <em>Proyecto de práctica / personal — en desarrollo activo.</em>
</p>

---

## 🚀 ¿Qué puedes hacer con Pafyro?

| Herramienta          | Descripción                                          |
| -------------------- | ---------------------------------------------------- |
| 🔗 **Unir PDFs**     | Combina varios archivos en uno solo                  |
| 🗜️ **Comprimir**     | Reduce el peso del PDF                               |
| 💧 **Marca de agua** | Añade texto como marca de agua                       |
| 🔢 **Numerar páginas** | Agrega numeración automática en el documento       |
| 🔄 **Rotar páginas** | Gira páginas individualmente                         |
| 🗑️ **Eliminar páginas** | Elimina las páginas que no necesites              |
| ↕️ **Reordenar páginas** | Arrastra y reorganiza el orden de las páginas    |
| 🖱️ **Drag & Drop**   | Carga archivos arrastrándolos directamente a la app  |

---

## 🛠️ Stack

- [Astro](https://astro.build/) — framework principal
- [pdf-lib](https://pdf-lib.js.org/) — creación y modificación de PDFs (unir, rotar, marca de agua, numeración, eliminar y reordenar páginas)
- [PDF.js](https://mozilla.github.io/pdf.js/) — renderizado y visualización de PDFs en el navegador

---

## ⚙️ Instalación

Requisitos previos: **Node.js 22.19.0** y **pnpm**.

```bash
# Clonar el repositorio
git clone https://github.com/Brandzv/Pafyro.git
cd pafyro

# Instalar dependencias
pnpm install

# Iniciar el servidor de desarrollo
pnpm run dev
```

Abre [http://localhost:4321](http://localhost:4321) en tu navegador.

---

## 📦 Comandos disponibles

| Comando        | Descripción                              |
| -------------- | ---------------------------------------- |
| `pnpm run dev` | Inicia el servidor de desarrollo         |
| `pnpm build`   | Genera el build de producción en `dist/` |
| `pnpm preview` | Previsualiza el build localmente         |

---

## 📁 Estructura del proyecto

```text
pafyro/
├── public/                # Archivos estáticos
├── src/
│   ├── components/
│   │   ├── icons/         # Iconos
│   │   ├── js/            # Lógica de componentes
│   │   └── ui/            # Componentes de interfaz
│   ├── layouts/           # Layouts de página
│   ├── pages/             # Rutas de la app
│   └── styles/            # Estilos globales
├── astro.config.mjs
├── tsconfig.json
├── pnpm-workspace.yaml
└── package.json
```

---

## 📌 Estado del proyecto

Este es un proyecto de **práctica y personal**. Puede haber bugs, cambios frecuentes y funcionalidades incompletas.

---

## 📝 Licencia

MIT — úsalo como quieras.

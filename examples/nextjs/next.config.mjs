/** @type {import("next").NextConfig} */
export default {
  images: {
    loader: "custom",
    loaderFile: "./imagepp-loader.js",
  },
};

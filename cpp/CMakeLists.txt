cmake_minimum_required(VERSION 3.16)
project(imagepp_client VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

string(COMPARE EQUAL "${CMAKE_SOURCE_DIR}" "${PROJECT_SOURCE_DIR}" IMAGEPP_CLIENT_TOP)
option(IMAGEPP_CLIENT_BUILD_TESTS "Build imagepp-client tests" ${IMAGEPP_CLIENT_TOP})
option(IMAGEPP_CLIENT_BUILD_EXAMPLES "Build imagepp-client examples" ${IMAGEPP_CLIENT_TOP})

find_package(axiospp CONFIG REQUIRED)
find_package(OpenSSL REQUIRED)

add_library(imagepp_client src/client.cc)
add_library(imagepp_client::imagepp_client ALIAS imagepp_client)
target_include_directories(imagepp_client PUBLIC $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include> $<INSTALL_INTERFACE:include>)
target_link_libraries(imagepp_client PUBLIC axiospp::axiospp PRIVATE OpenSSL::Crypto)

if(IMAGEPP_CLIENT_BUILD_TESTS)
  enable_testing()
  add_executable(imagepp_client_tests tests/client.test.cc)
  target_link_libraries(imagepp_client_tests PRIVATE imagepp_client)
  target_compile_definitions(imagepp_client_tests PRIVATE IMAGEPP_VECTORS="${CMAKE_CURRENT_SOURCE_DIR}/../test-vectors/signing.json")
  add_test(NAME imagepp_client_tests COMMAND imagepp_client_tests)
endif()

if(IMAGEPP_CLIENT_BUILD_EXAMPLES)
  add_executable(imagepp_upload examples/upload.cc)
  target_link_libraries(imagepp_upload PRIVATE imagepp_client)
endif()

include(GNUInstallDirs)
include(CMakePackageConfigHelpers)
install(TARGETS imagepp_client EXPORT imagepp_clientTargets ARCHIVE DESTINATION ${CMAKE_INSTALL_LIBDIR} LIBRARY DESTINATION ${CMAKE_INSTALL_LIBDIR})
install(DIRECTORY include/ DESTINATION ${CMAKE_INSTALL_INCLUDEDIR})
install(EXPORT imagepp_clientTargets NAMESPACE imagepp_client:: DESTINATION ${CMAKE_INSTALL_LIBDIR}/cmake/imagepp_client)
configure_package_config_file(cmake/imagepp_clientConfig.cmake.in ${CMAKE_CURRENT_BINARY_DIR}/imagepp_clientConfig.cmake
  INSTALL_DESTINATION ${CMAKE_INSTALL_LIBDIR}/cmake/imagepp_client)
write_basic_package_version_file(${CMAKE_CURRENT_BINARY_DIR}/imagepp_clientConfigVersion.cmake COMPATIBILITY SameMinorVersion)
install(FILES ${CMAKE_CURRENT_BINARY_DIR}/imagepp_clientConfig.cmake ${CMAKE_CURRENT_BINARY_DIR}/imagepp_clientConfigVersion.cmake
  DESTINATION ${CMAKE_INSTALL_LIBDIR}/cmake/imagepp_client)

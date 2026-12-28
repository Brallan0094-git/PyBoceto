package com.pyboceto.app;

import com.pyboceto.app.IAnfitrion;

interface IEjecutor {
    int pid();
    void iniciar(String cfg, IAnfitrion anfitrion);
    void enviar(String json);
}

package com.youzu.fts.auth;

import java.io.Serializable;
import java.util.UUID;

public record SessionPrincipal(UUID id, long authVersion) implements Serializable { }
